"""DuckDB's memory and spill-to-disk limits and the work folder: 2GB / 20GB and crosshire-work by
default, set from the page and kept in COMPARE_SETTINGS, and fixed by COMPARE_DUCKDB_MEMORY /
COMPARE_DUCKDB_DISK / COMPARE_WORK_DIR when those are set."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import duckdb

from tablecmp import sources
from tablecmp.sql import SPACE_MARGIN, memory_limit_bytes, scratch, size_bytes, space_error, spill_cap
from tablecmp.web.app import create_app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("COMPARE_WORK_DIR", str(tmp_path / "w"))
    monkeypatch.delenv("COMPARE_DUCKDB_MEMORY", raising=False)
    monkeypatch.delenv("COMPARE_DUCKDB_DISK", raising=False)
    return TestClient(create_app(), headers={"X-Compare": "1"})


def _disk(con) -> int:
    text = con.execute("SELECT current_setting('max_temp_directory_size')").fetchone()[0]
    return size_bytes(text)


def test_defaults_are_two_gigabytes_of_memory_and_twenty_of_disk(client):
    got = client.get("/api/engine").json()
    assert (got["memory"], got["memory_from"], got["disk"], got["disk_from"]) == ("2GB", "default", "20GB", "default")
    assert got["machine_memory"] > 0
    con = scratch()
    assert 1_800_000_000 < memory_limit_bytes(con) <= 2_000_000_000
    assert 18 * 2 ** 30 <= _disk(con) <= 20_000_000_000


def test_the_page_sets_the_limits_for_the_next_connection(client):
    r = client.put("/api/engine", json={"memory": "1GB", "disk": "5GB"})
    assert r.status_code == 200 and r.json()["memory_from"] == "saved"
    con = scratch()
    assert 900_000_000 < memory_limit_bytes(con) <= 1_000_000_000
    assert 4 * 2 ** 30 <= _disk(con) <= 5_000_000_000
    assert client.get("/api/engine").json()["disk"] == "5GB"


@pytest.mark.parametrize("memory,disk,says", [("banana", "5GB", "not a size"), ("100MB", "5GB", "at least 256MB"),
                                              ("1GB", "100MB", "at least 1GB"), ("100000GB", "5GB", "at most")])
def test_a_bad_limit_is_refused_and_nothing_changes(client, memory, disk, says):
    r = client.put("/api/engine", json={"memory": memory, "disk": disk})
    assert r.status_code == 422 and says in r.text
    assert client.get("/api/engine").json()["memory_from"] == "default"


def test_the_environment_wins_over_the_page(client, monkeypatch):
    client.put("/api/engine", json={"memory": "1GB", "disk": "5GB"})
    monkeypatch.setenv("COMPARE_DUCKDB_MEMORY", "1.5GB")
    got = client.get("/api/engine").json()
    assert (got["memory"], got["memory_from"], got["disk_from"]) == ("1.5GB", "env", "saved")


def test_a_size_is_kept_as_duckdb_reads_it(client):
    assert client.put("/api/engine", json={"memory": "1 000MB", "disk": "5GB"}).status_code == 422
    r = client.put("/api/engine", json={"memory": "1.5 GiB", "disk": "5GB"})
    assert r.status_code == 200 and r.json()["memory"] == "1.5GiB"
    scratch().close()                   # DuckDB takes what was kept


def test_a_bad_value_in_the_file_falls_back_to_the_default(client, tmp_path):
    client.put("/api/engine", json={"memory": "1GB", "disk": "5GB"})
    f = tmp_path / "settings.json"
    f.write_text('{"memory": "1 000MB", "disk": "5GB"}', encoding="utf-8")
    got = client.get("/api/engine").json()
    assert (got["memory_from"], got["disk_from"]) == ("default", "saved")
    scratch().close()


def test_a_limit_fixed_by_the_environment_is_not_checked_or_kept(client, monkeypatch, tmp_path):
    monkeypatch.setenv("COMPARE_DUCKDB_MEMORY", "4G")
    r = client.put("/api/engine", json={"memory": "4G", "disk": "30GB"})
    assert r.status_code == 200 and r.json()["disk"] == "30GB"
    monkeypatch.delenv("COMPARE_DUCKDB_MEMORY")
    assert client.get("/api/engine").json()["memory_from"] == "default"


def _temp(con) -> str:
    return con.execute("SELECT current_setting('temp_directory')").fetchone()[0]


@pytest.fixture()
def free_client(client, tmp_path, monkeypatch):
    """The page with no COMPARE_WORK_DIR, and the default folder under tmp_path."""
    monkeypatch.delenv("COMPARE_WORK_DIR")
    monkeypatch.setattr(sources, "APP_DIR", tmp_path / "app")
    return client


def test_the_work_folder_is_shown_with_its_free_space_and_saved_from_the_page(free_client, tmp_path):
    got = free_client.get("/api/engine").json()
    assert got["work_dir"] == str(tmp_path / "app" / "crosshire-work") and got["work_dir_from"] == "default"
    assert got["default_work_dir"] == got["work_dir"] and got["work_free"] > 0
    r = free_client.put("/api/engine", json={"memory": "1GB", "disk": "5GB", "work_dir": str(tmp_path / "big")})
    assert r.status_code == 200 and r.json()["work_dir"] == str(tmp_path / "big") and r.json()["work_dir_from"] == "saved"
    assert _temp(scratch()).startswith(str(tmp_path / "big" / "duckdb"))
    # limits saved without a folder keep the folder, and a folder saved keeps the limits
    free_client.put("/api/engine", json={"memory": "1.5GB", "disk": "5GB"})
    got = free_client.get("/api/engine").json()
    assert (got["memory"], got["work_dir_from"]) == ("1.5GB", "saved")
    r = free_client.put("/api/engine", json={"memory": "1.5GB", "disk": "5GB", "work_dir": ""})
    assert r.json()["work_dir_from"] == "default" and r.json()["memory"] == "1.5GB"


@pytest.mark.parametrize("folder,says", [("relative/here", "full path"), (None, "Cannot write")])
def test_a_folder_that_cannot_be_written_is_refused(free_client, tmp_path, folder, says):
    if folder is None:
        (tmp_path / "a_file").write_text("x")
        folder = str(tmp_path / "a_file" / "sub")
    r = free_client.put("/api/engine", json={"memory": "2GB", "disk": "20GB", "work_dir": folder})
    assert r.status_code == 422 and says in r.json()["detail"]
    assert free_client.get("/api/engine").json()["work_dir_from"] == "default"


def test_the_environment_fixes_the_work_folder(client, tmp_path):
    r = client.put("/api/engine", json={"memory": "2GB", "disk": "20GB", "work_dir": str(tmp_path / "other")})
    got = r.json()
    assert (got["work_dir"], got["work_dir_from"]) == (str(tmp_path / "w"), "env")
    assert not (tmp_path / "other").exists()


def test_every_connection_spills_into_a_folder_of_its_own(client, tmp_path):
    a, b = scratch(), scratch()
    assert _temp(a) != _temp(b) and _temp(a).startswith(str(tmp_path / "w" / "duckdb"))


def test_the_spill_never_takes_the_drive_past_its_margin(tmp_path, monkeypatch):
    from collections import namedtuple
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr("shutil.disk_usage", lambda _p: usage(0, 0, SPACE_MARGIN + 3 * 2 ** 30))
    assert spill_cap("20GB", tmp_path) == 3 * 2 ** 30
    assert spill_cap("1GB", tmp_path) == 10 ** 9
    monkeypatch.setattr("shutil.disk_usage", lambda _p: usage(0, 0, 2 ** 20))
    assert spill_cap("20GB", tmp_path) == 0


def test_running_out_of_disk_is_said_plainly(client, tmp_path):
    exc = duckdb.IOException('Could not write file "x\\duckdb_temp_storage_DEFAULT-0.tmp": There is not enough space on the disk.')
    said = space_error(exc)
    assert str(tmp_path / "w") in said and "free" in said and "Run settings" in said and "20GB" in said
    assert space_error(duckdb.IOException("No such file")) == ""
    from tablecmp.values import plain_error
    assert plain_error(exc, [], []) == said             # what a failed run or preview says
    con = scratch()
    con.execute("SET memory_limit = '64MB'")
    con.execute("SET max_temp_directory_size = '0B'")
    with pytest.raises(duckdb.Error) as got:
        con.execute("CREATE TABLE t AS SELECT range i, md5(range::VARCHAR) || md5(range::VARCHAR) s FROM range(3000000)")
    assert "Run settings" in space_error(got.value)


def test_a_folder_holding_other_files_is_refused_so_the_sweep_cannot_touch_them(free_client, tmp_path):
    (tmp_path / "mine").mkdir()
    (tmp_path / "mine" / "sales__2024.csv").write_text("x")
    r = free_client.put("/api/engine", json={"memory": "2GB", "disk": "20GB", "work_dir": str(tmp_path / "mine")})
    assert r.status_code == 422 and "already holds files" in r.json()["detail"]
    ok = free_client.put("/api/engine", json={"memory": "2GB", "disk": "20GB", "work_dir": str(tmp_path / "new")})
    assert ok.status_code == 200
    (tmp_path / "new" / "cmp_old").mkdir()                 # used, then chosen again: still accepted
    again = free_client.put("/api/engine", json={"memory": "2GB", "disk": "20GB", "work_dir": str(tmp_path / "new")})
    assert again.status_code == 200
