#!/usr/bin/env python3
"""Focused regression tests for cache and public portfolio contracts."""

import asyncio
import csv
import io
import sys
import tempfile
import unittest
import json
import re
import subprocess
import http.client
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import pandas as pd
from fastapi import HTTPException
from starlette.requests import Request

from backend import trading_backend as tb
from backend import etoro_proxy as ep



class DipServerScoringRegressionTests(unittest.TestCase):
    FIXTURE = [{'inputs': {'No.': 45, 'Ticker': 'HONA', 'Company': 'Honeywell Aerospace Inc', 'Fwd P/E': 0, 'PEG': 0, 'P/S': 0, 'P/B': 0, 'P/FCF': 0, 'EPS This Y': 0, 'EPS Next Y': 0, 'Sales Q/Q': 0, 'Curr R': 1.53, 'Debt/Eq': 0, 'Perf Half': 0, 'Beta': 0, 'SMA50': -0.038, 'SMA200': -0.1566, '52W High': -0.4691, 'RSI': 47.39, 'Rel Volume': 0.78, 'Price': 157.94, 'ROIC': 0, 'Oper M': 0, 'Sales YoY TTM': 0, 'EPS YoY TTM': 0, 'LTDebt/Eq': 0, 'Short Float': 0.0272}, 'expected_fa_from_excel': 56, 'expected_ta_same_row': 20}, {'inputs': {'No.': 19, 'Ticker': 'BKNG', 'Company': 'Booking Holdings Inc', 'Fwd P/E': 12.98, 'PEG': 0.79, 'P/S': 4.27, 'P/B': 0, 'P/FCF': 12.63, 'EPS This Y': 0.1467, 'EPS Next Y': 0.1808, 'Sales Q/Q': 0.0815, 'Curr R': 1.09, 'Debt/Eq': 0, 'Perf Half': -0.0756, 'Beta': 1.16, 'SMA50': -0.1392, 'SMA200': -0.1152, '52W High': -0.2738, 'RSI': 36.48, 'Rel Volume': 0.62, 'Price': 160.34, 'ROIC': 0.9113, 'Oper M': 0.3517, 'Sales YoY TTM': 0.1285, 'EPS YoY TTM': 0.5624, 'LTDebt/Eq': 0, 'Short Float': 0.0302}, 'expected_fa_from_excel': 88, 'expected_ta_same_row': 26}, {'inputs': {'No.': 14, 'Ticker': 'APP', 'Company': 'Applovin Corp', 'Fwd P/E': 13.81, 'PEG': 0.37, 'P/S': 13.58, 'P/B': 29.37, 'P/FCF': 20.48, 'EPS This Y': 0.615, 'EPS Next Y': 0.2736, 'Sales Q/Q': 0.5282, 'Curr R': 4.3, 'Debt/Eq': 1.11, 'Perf Half': -0.2921, 'Beta': 2.47, 'SMA50': -0.1293, 'SMA200': -0.3785, '52W High': -0.6246, 'RSI': 35.41, 'Rel Volume': 0.56, 'Price': 277.04, 'ROIC': 0.6603, 'Oper M': 0.7774, 'Sales YoY TTM': 0.2852, 'EPS YoY TTM': 0.9065000000000001, 'LTDebt/Eq': 1.11, 'Short Float': 0.0435}, 'expected_fa_from_excel': 81, 'expected_ta_same_row': 32}, {'inputs': {'No.': 43, 'Ticker': 'MRP', 'Company': 'Millrose Properties Inc', 'Fwd P/E': 6.91, 'PEG': 0.73, 'P/S': 4.53, 'P/B': 0.63, 'P/FCF': 0.66, 'EPS This Y': 0.2541, 'EPS Next Y': 0.05769999999999999, 'Sales Q/Q': 0.3211, 'Curr R': 0.09, 'Debt/Eq': 0.43, 'Perf Half': -0.2686, 'Beta': 0.44, 'SMA50': -0.2176, 'SMA200': -0.2345, '52W High': -0.3323, 'RSI': 19.63, 'Rel Volume': 2.57, 'Price': 22.36, 'ROIC': 0.0571, 'Oper M': 0.8511, 'Sales YoY TTM': 2.2824, 'EPS YoY TTM': 8.9054, 'LTDebt/Eq': 0.42, 'Short Float': 0.0549}, 'expected_fa_from_excel': 80, 'expected_ta_same_row': 43}, {'inputs': {'No.': 48, 'Ticker': 'INTU', 'Company': 'Intuit Inc', 'Fwd P/E': 11.52, 'PEG': 0.54, 'P/S': 3.77, 'P/B': 4.28, 'P/FCF': 9.39, 'EPS This Y': 0.3697, 'EPS Next Y': 0.1388, 'Sales Q/Q': 0.1365, 'Curr R': 1.51, 'Debt/Eq': 0.44, 'Perf Half': -0.1373, 'Beta': 0.96, 'SMA50': -0.05889999999999999, 'SMA200': -0.2124, '52W High': -0.5607, 'RSI': 50.92, 'Rel Volume': 0.66, 'Price': 302.75, 'ROIC': 0.1751, 'Oper M': 0.288, 'Sales YoY TTM': 0.139, 'EPS YoY TTM': 0.1957, 'LTDebt/Eq': 0.37, 'Short Float': 0.0278}, 'expected_fa_from_excel': 91, 'expected_ta_same_row': 28}, {'inputs': {'No.': 16, 'Ticker': 'ASML', 'Company': 'ASML Holding NV', 'Fwd P/E': 29.44, 'PEG': 0.77, 'P/S': 16.66, 'P/B': 27.5, 'P/FCF': 60.58, 'EPS This Y': 0.4767, 'EPS Next Y': 0.3862, 'Sales Q/Q': 0.2438, 'Curr R': 1.33, 'Debt/Eq': 0.09, 'Perf Half': 0.2043, 'Beta': 1.78, 'SMA50': 0.024, 'SMA200': 0.1399, '52W High': -0.1098, 'RSI': 52.44, 'Rel Volume': 0.81, 'Price': 1780.34, 'ROIC': 0.4557, 'Oper M': 0.3542, 'Sales YoY TTM': 0.1787, 'EPS YoY TTM': 0.2314, 'LTDebt/Eq': 0.09, 'Short Float': 0.0038}, 'expected_fa_from_excel': 81, 'expected_ta_same_row': 10}, {'inputs': {'No.': 12, 'Ticker': 'GRAB', 'Company': 'Grab Holdings Limited', 'Fwd P/E': 18.5, 'PEG': 0.33, 'P/S': 3.49, 'P/B': 1.92, 'P/FCF': 0, 'EPS This Y': 1.4809, 'EPS Next Y': 0.1581, 'Sales Q/Q': 0.2173, 'Curr R': 1.52, 'Debt/Eq': 0.3, 'Perf Half': -0.1332, 'Beta': 0.81, 'SMA50': -0.0426, 'SMA200': -0.1587, '52W High': -0.5015999999999999, 'RSI': 51.79, 'Rel Volume': 1.43, 'Price': 3.19, 'ROIC': 0.08310000000000001, 'Oper M': 0.08839999999999999, 'Sales YoY TTM': 0.2145, 'EPS YoY TTM': 4.3018, 'LTDebt/Eq': 0.06, 'Short Float': 0.0942}, 'expected_fa_from_excel': 77, 'expected_ta_same_row': 31}, {'inputs': {'No.': 66, 'Ticker': 'MU', 'Company': 'Micron Technology Inc', 'Fwd P/E': 4.93, 'PEG': 0.12, 'P/S': 8.73, 'P/B': 8.41, 'P/FCF': 19.71, 'EPS This Y': 1.3058, 'EPS Next Y': 0.1992, 'Sales Q/Q': 3.7927, 'Curr R': 3.31, 'Debt/Eq': 0.04, 'Perf Half': 1.4466, 'Beta': 2.33, 'SMA50': 0.0541, 'SMA200': 0.4665, '52W High': -0.1801, 'RSI': 50.2, 'Rel Volume': 0.61, 'Price': 1029, 'ROIC': 0.5939, 'Oper M': 0.7501000000000001, 'Sales YoY TTM': 2.5633, 'EPS YoY TTM': 8.8473, 'LTDebt/Eq': 0.03, 'Short Float': 0.0231}, 'expected_fa_from_excel': 92, 'expected_ta_same_row': 8}, {'inputs': {'No.': 92, 'Ticker': 'TMUS', 'Company': 'T-Mobile US Inc', 'Fwd P/E': 10.64, 'PEG': 0.53, 'P/S': 1.73, 'P/B': 2.84, 'P/FCF': 10.07, 'EPS This Y': 0.1238, 'EPS Next Y': 0.2784, 'Sales Q/Q': 0.0785, 'Curr R': 0.92, 'Debt/Eq': 2.12, 'Perf Half': -0.2408, 'Beta': 0.38, 'SMA50': -0.1502, 'SMA200': -0.2196, '52W High': -0.3569, 'RSI': 29.06, 'Rel Volume': 4.1, 'Price': 148.58, 'ROIC': 0.0641, 'Oper M': 0.2117, 'Sales YoY TTM': 0.0968, 'EPS YoY TTM': -0.1002, 'LTDebt/Eq': 1.93, 'Short Float': 0.0301}, 'expected_fa_from_excel': 55, 'expected_ta_same_row': 41}, {'inputs': {'No.': 30, 'Ticker': 'FOUR', 'Company': 'Shift4 Payments Inc', 'Fwd P/E': 6.54, 'PEG': 0.52, 'P/S': 0.66, 'P/B': 5.15, 'P/FCF': 7.29, 'EPS This Y': 0.0062, 'EPS Next Y': 0.1753, 'Sales Q/Q': 0.3403, 'Curr R': 1.21, 'Debt/Eq': 2.82, 'Perf Half': -0.0946, 'Beta': 1.52, 'SMA50': -0.0723, 'SMA200': -0.1711, '52W High': -0.5, 'RSI': 49.67, 'Rel Volume': 0.91, 'Price': 40, 'ROIC': 0.0171, 'Oper M': 0.0966, 'Sales YoY TTM': 0.3244, 'EPS YoY TTM': -0.7881999999999999, 'LTDebt/Eq': 2.81, 'Short Float': 0.2626}, 'expected_fa_from_excel': 46, 'expected_ta_same_row': 25}, {'inputs': {'No.': 42, 'Ticker': 'GOOG', 'Company': 'Alphabet Inc', 'Fwd P/E': 22.94, 'PEG': 1.23, 'P/S': 9.59, 'P/B': 6.83, 'P/FCF': 80.34, 'EPS This Y': 0.9062, 'EPS Next Y': -0.264, 'Sales Q/Q': 0.2398, 'Curr R': 2.72, 'Debt/Eq': 0.18, 'Perf Half': 0.1018, 'Beta': 1.19, 'SMA50': 0.013, 'SMA200': 0.028, '52W High': -0.14, 'RSI': 55.93, 'Rel Volume': 0.63, 'Price': 347.86, 'ROIC': 0.3233, 'Oper M': 0.3396, 'Sales YoY TTM': 0.2023, 'EPS YoY TTM': 1.1271, 'LTDebt/Eq': 0.18, 'Short Float': 0.0101}, 'expected_fa_from_excel': 80, 'expected_ta_same_row': 8}, {'inputs': {'No.': 11, 'Ticker': 'AMD', 'Company': 'Advanced Micro Devices Inc', 'Fwd P/E': 37.91, 'PEG': 0.49, 'P/S': 24.03, 'P/B': 14.76, 'P/FCF': 118.14, 'EPS This Y': 0.8321, 'EPS Next Y': 1.0994, 'Sales Q/Q': 0.5011, 'Curr R': 2.61, 'Debt/Eq': 0.06, 'Perf Half': 1.4816, 'Beta': 2.46, 'SMA50': 0.1497, 'SMA200': 0.5782, '52W High': -0.0766, 'RSI': 57.19, 'Rel Volume': 0.59, 'Price': 608.1, 'ROIC': 0.0911, 'Oper M': 0.1571, 'Sales YoY TTM': 0.3954, 'EPS YoY TTM': 1.2582, 'LTDebt/Eq': 0.05, 'Short Float': 0.0242}, 'expected_fa_from_excel': 74, 'expected_ta_same_row': 0}, {'inputs': {'No.': 76, 'Ticker': 'PDD', 'Company': 'PDD Holdings Inc ADR', 'Fwd P/E': 6.65, 'PEG': 0.69, 'P/S': 1.8, 'P/B': 1.75, 'P/FCF': 0, 'EPS This Y': -0.0552, 'EPS Next Y': 0.1989, 'Sales Q/Q': 0.1482, 'Curr R': 2.62, 'Debt/Eq': 0.01, 'Perf Half': -0.1879, 'Beta': -0.04, 'SMA50': -0.0208, 'SMA200': -0.1325, '52W High': -0.4165, 'RSI': 55.91, 'Rel Volume': 1.13, 'Price': 81.35, 'ROIC': 0.2014, 'Oper M': 0.222, 'Sales YoY TTM': 0.1353, 'EPS YoY TTM': -0.0242, 'LTDebt/Eq': 0.01, 'Short Float': 0.0213}, 'expected_fa_from_excel': 83, 'expected_ta_same_row': 25}, {'inputs': {'No.': 69, 'Ticker': 'NVDA', 'Company': 'NVIDIA Corp', 'Fwd P/E': 14.54, 'PEG': 0.22, 'P/S': 18.24, 'P/B': 24.18, 'P/FCF': 43.51, 'EPS This Y': 0.9451, 'EPS Next Y': 0.6999, 'Sales Q/Q': 1.0585, 'Curr R': 4.59, 'Debt/Eq': 0.17, 'Perf Half': 0.2155, 'Beta': 2.19, 'SMA50': 0.03240000000000001, 'SMA200': 0.1342, '52W High': -0.0579, 'RSI': 52.96, 'Rel Volume': 0.7, 'Price': 229.28, 'ROIC': 0.7242000000000001, 'Oper M': 0.6520999999999999, 'Sales YoY TTM': 0.8338, 'EPS YoY TTM': 1.2442, 'LTDebt/Eq': 0.16, 'Short Float': 0.0134}, 'expected_fa_from_excel': 89, 'expected_ta_same_row': 3}]

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        for name, value in {"DIP_SCORES_FILE": root / "dip_scores.json",
                            "DIP_ELITE_STATE_FILE": root / "dip_elite_state.json",
                            "DIP_HISTORY_DIR": root / "dip_history",
                            "FINVIZ_SCREENERS_FILE": root / "finviz_screeners.json"}.items():
            patcher = patch.object(tb, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.dict(tb.os.environ, {"FINVIZ_API_KEY": "test-only-secret"})
        patcher.start()
        self.addCleanup(patcher.stop)
        for name in ("_prepare_scanner_daily_cache", "start_roic_fundamentals_enrichment"):
            patcher = patch.object(tb, name, return_value=[])
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.object(tb, "_fetch_finviz_full_columns", return_value=({}, set(), []))
        patcher.start()
        self.addCleanup(patcher.stop)

    def csv_text(self, rows=None, omit=None, percent_sign=True):
        rows = rows or [item["inputs"] for item in self.FIXTURE]
        headers = list(reversed(["Ticker", "Company", *tb.DIP_EXPORT_COLUMNS]))
        if omit:
            headers.remove(omit)
        stream = io.StringIO()
        writer = csv.DictWriter(stream, fieldnames=headers)
        writer.writeheader()
        for row in rows:
            record = {"Ticker": row["Ticker"], "Company": row.get("Company", "")}
            for header, name in tb.DIP_EXPORT_COLUMNS.items():
                value = row.get(name)
                if value is None:
                    value = "-"
                elif name in tb.DIP_PERCENT_INPUTS:
                    value = str(value * 100) + ("%" if percent_sign else "")
                record[header] = value
            writer.writerow({h: record[h] for h in headers})
        return stream.getvalue()

    def response(self, text):
        from unittest.mock import MagicMock
        response = MagicMock()
        response.status_code = 200
        response.content = text.encode()
        response.__enter__.return_value = response
        return response

    def test_golden_fa_and_same_row_ta(self):
        for fixture in self.FIXTURE:
            with self.subTest(ticker=fixture["inputs"]["Ticker"]):
                score = tb.compute_dip_scores_v3(fixture["inputs"])
                self.assertEqual(score["fa"], fixture["expected_fa_from_excel"])
                self.assertEqual(score["ta"], fixture["expected_ta_same_row"])
                self.assertEqual(score["total"], score["fa"] + score["ta"])

    def test_cross_row_independence(self):
        rows = [dict(f["inputs"]) for f in self.FIXTURE]
        before = {r["Ticker"]: tb.compute_dip_scores_v3(r) for r in rows}
        rows[0].update({"RSI": 50, "SMA50": 0.1, "SMA200": 0.1,
                        "52W High": 0, "Perf Half": 0.1, "Beta": 2, "Rel Volume": 3})
        after = {r["Ticker"]: tb.compute_dip_scores_v3(r) for r in rows}
        self.assertNotEqual(before[rows[0]["Ticker"]]["ta"], after[rows[0]["Ticker"]]["ta"])
        self.assertEqual(before[rows[0]["Ticker"]]["fa"], after[rows[0]["Ticker"]]["fa"])
        for row in rows[1:]:
            self.assertEqual(before[row["Ticker"]], after[row["Ticker"]])

    def test_csv_shuffled_headers_percent_and_missing(self):
        row = dict(self.FIXTURE[1]["inputs"], **{"Fwd P/E": None, "ROIC": 0.152})
        for signed in (True, False):
            parsed = tb._parse_dip_elite_csv(self.csv_text([row], percent_sign=signed))[0]
            self.assertAlmostEqual(parsed["ROIC"], 0.152)
            self.assertEqual(parsed["RSI"], row["RSI"])
            self.assertEqual(parsed["Rel Volume"], row["Rel Volume"])
            score = tb.compute_dip_scores_v3(parsed)
            self.assertEqual(score["components"]["Fwd P/E"], 6)
            self.assertIn("Fwd P/E", score["components"]["missing_inputs"])
        for invalid in ("", "-", "bad", float("nan"), float("inf")):
            score = tb.compute_dip_scores_v3({"Fwd P/E": invalid})
            self.assertIn("Fwd P/E", score["components"]["missing_inputs"])
            json.dumps(score, allow_nan=False)

    def test_missing_ttm_keeps_previous_file(self):
        tb.save_dip_scores({"OLD": {"total": 95}})
        original = tb.DIP_SCORES_FILE.read_bytes()
        for header in ("Sales Year Over Year TTM", "EPS Year Over Year TTM"):
            with patch.object(tb.requests, "get", return_value=self.response(self.csv_text(omit=header))):
                result = tb.refresh_dip_from_finviz_elite("manual")
            self.assertFalse(result["ok"])
            self.assertIn(header, result["error"])
            self.assertEqual(tb.DIP_SCORES_FILE.read_bytes(), original)
        self.assertFalse(tb.DIP_HISTORY_DIR.exists())

    def test_output_consumers_dedupe_history_and_export_params(self):
        import gzip
        first = self.FIXTURE[1]["inputs"]
        second = dict(first, **{"Price": 999, "RSI": 1})
        with patch.object(tb.requests, "get", side_effect=[self.response(self.csv_text([first])),
                self.response(self.csv_text([second, self.FIXTURE[0]["inputs"]]))]) as fetch:
            result = tb.refresh_dip_from_finviz_elite("manual")
        self.assertTrue(result["ok"])
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual(fetch.call_args_list[0].kwargs["params"]["v"], "151")
        self.assertEqual(fetch.call_args_list[1].kwargs["params"]["ft"], "4")
        self.assertNotIn("r", fetch.call_args_list[0].kwargs["params"])
        scores = tb.load_dip_scores()
        self.assertEqual(scores["BKNG"]["price"], first["Price"])
        self.assertEqual(len(scores["BKNG"]["screeners"]), 2)
        self.assertEqual(scores["BKNG"]["rank"], 1)
        self.assertIsNone(scores["BKNG"]["sheet_rank"])
        self.assertEqual(scores["BKNG"]["label"], tb._dip_label(scores["BKNG"]["total"]))
        with patch.object(tb, "_get_portfolio_holdings", return_value=[]):
            self.assertEqual(tb.scanner_universe_from_dip()[0], ["BKNG", "HONA"])
        total, _ = tb._position_dip_metrics("BKNG", 100, 1000, scores)
        state = tb._dca_trigger_state([{"amount": 100, "pnl": -30, "pnlPct": -30,
            "openDateTime": "2026-01-01"}], total, {},
            {"dca_dip_min": 95, "dca_last_tranche_pct": 20, "dca_loss_pct": 20})
        self.assertTrue(state["dip_score_threshold_met"])
        self.assertEqual(state["status"], "eligible")
        snapshot = next(tb.DIP_HISTORY_DIR.glob("*.json.gz"))
        with gzip.open(snapshot, "rt", encoding="utf-8") as handle:
            history = json.load(handle)
        self.assertEqual({k: history[k] for k in scores}, scores)
        self.assertEqual(history["_meta"]["rules_version"], 3)
        self.assertEqual(history["BKNG"]["raw_inputs"]["Ticker"], "BKNG")
        self.assertNotIn("test-only-secret", json.dumps(history))

    def test_scheduler_once_on_disk_restart_and_no_key(self):
        now = datetime(2026, 10, 23, 23, 25, tzinfo=timezone.utc)
        with patch.object(tb.requests, "get", return_value=self.response(self.csv_text())) as fetch:
            self.assertIsNone(tb._maybe_refresh_dip_elite(now.replace(minute=24)))
            self.assertTrue(tb._maybe_refresh_dip_elite(now)["ok"])
            # No in-memory scheduler marker survives: a new lock plus the disk state is enough.
            with patch.object(tb, "_dip_elite_lock", threading.Lock()):
                self.assertIsNone(tb._maybe_refresh_dip_elite(now.replace(minute=26)))
            self.assertEqual(fetch.call_count, 2)
            with patch.dict(tb.os.environ, {"FINVIZ_API_KEY": ""}):
                self.assertIsNone(tb._maybe_refresh_dip_elite(now.replace(day=26)))
                self.assertIsNone(tb.get_dip_elite_status()["next_scheduled_run"])
            self.assertIsNone(tb._maybe_refresh_dip_elite(now.replace(day=24)))
            self.assertEqual(fetch.call_count, 2)

    def test_failed_or_interrupted_schedule_does_not_repeat_and_secrets_scrubbed(self):
        now = datetime(2026, 10, 23, 23, 25, tzinfo=timezone.utc)
        with patch.object(tb.requests, "get", side_effect=RuntimeError("auth=test-only-secret test-only-secret")) as fetch:
            result = tb._maybe_refresh_dip_elite(now)
            self.assertFalse(result["ok"])
            self.assertIsNone(tb._maybe_refresh_dip_elite(now))
            self.assertEqual(fetch.call_count, 1)
        self.assertNotIn("test-only-secret", json.dumps(result))
        self.assertNotIn("test-only-secret", json.dumps(tb.get_dip_elite_status()))
        self.assertNotIn("test-only-secret", tb.DIP_ELITE_STATE_FILE.read_text())
        tb._atomic_write_json(tb.DIP_ELITE_STATE_FILE, {"last_scheduled_day": "2026-10-23", "running": True})
        with patch.object(tb.requests, "get", return_value=self.response(self.csv_text())) as fetch:
            self.assertTrue(tb._maybe_refresh_dip_elite(now)["ok"])
            self.assertEqual(fetch.call_count, 2)
        # A crash after scores were saved but before the final state write is recoverable.
        tb._atomic_write_json(tb.DIP_ELITE_STATE_FILE, {"last_scheduled_day": "2026-10-23", "running": True})
        with patch.object(tb.requests, "get") as fetch:
            self.assertIsNone(tb._maybe_refresh_dip_elite(now))
            fetch.assert_not_called()
        self.assertTrue(tb._load_dip_elite_state()["ok"])

    def test_refresh_pipeline_keeps_ta_on_its_own_ticker(self):
        rows = [dict(f["inputs"]) for f in self.FIXTURE]
        with patch.object(tb.requests, "get", return_value=self.response(self.csv_text(rows))):
            self.assertTrue(tb.refresh_dip_from_finviz_elite("manual")["ok"])
        before = tb.load_dip_scores()
        for fixture in self.FIXTURE:
            score = before[fixture["inputs"]["Ticker"]]
            self.assertEqual(score["fa"], fixture["expected_fa_from_excel"])
            self.assertEqual(score["ta"], fixture["expected_ta_same_row"])
        rows[0]["RSI"] = 20
        with patch.object(tb.requests, "get", return_value=self.response(self.csv_text(rows))):
            self.assertTrue(tb.refresh_dip_from_finviz_elite("manual")["ok"])
        after = tb.load_dip_scores()
        self.assertNotEqual(before["HONA"]["ta"], after["HONA"]["ta"])
        for row in rows[1:]:
            self.assertEqual(before[row["Ticker"]]["ta"], after[row["Ticker"]]["ta"])

    def test_stable_ties_and_pagination_is_dropped(self):
        first = dict(self.FIXTURE[0]["inputs"], Ticker="ZZZ")
        second = dict(first, Ticker="AAA")
        tb._atomic_write_json(tb.FINVIZ_SCREENERS_FILE,
            [tb.FINVIZ_DEFAULT_SCREENERS[0] + "&r=21", tb.FINVIZ_DEFAULT_SCREENERS[1]])
        with patch.object(tb.requests, "get", return_value=self.response(self.csv_text([first, second]))) as fetch:
            self.assertTrue(tb.refresh_dip_from_finviz_elite("manual")["ok"])
        self.assertEqual(list(tb.load_dip_scores())[:2], ["ZZZ", "AAA"])
        self.assertNotIn("r", fetch.call_args_list[0].kwargs["params"])

    def test_single_flight(self):
        with tb._dip_elite_lock:
            self.assertTrue(tb.refresh_dip_from_finviz_elite("manual")["running"])


class PortfolioPerformanceRegressionTests(unittest.TestCase):
    def fixture(self):
        dates = [date(2025, 1, d) for d in (3, 6, 7)]
        histories = {s: list(zip(dates, prices)) for s, prices in {
            "AMD": [100, 110, 120], "NET": [40, 50, 60],
            "QQQ": [100, 120, 150], "SPY": [100, 110, 121]}.items()}
        lots = [{"symbol": "AMD", "amount": 100, "opened": dates[0], "pnl": 20},
                {"symbol": "NET", "amount": 300, "opened": dates[1], "pnl": 60}]
        return lots, histories

    def test_two_lots_value_over_invested(self):
        lots, histories = self.fixture()
        points = tb._portfolio_performance_series(lots, histories)["points"]
        self.assertEqual([p["portfolio_pct"] for p in points], [0, 2.5, 20])

    def test_real_entry_price_is_used_so_last_point_matches_broker_pnl(self):
        # AMD kúpené cez deň za 95, close v ten deň 100, dnes 120. Broker P/L
        # je +26,3 %; close/close by ukázal len +20 % a graf by sa rozišiel
        # s kartou "Moje výbery vs index", ktorá počíta zo skutočného P/L.
        lots, histories = self.fixture()
        lots = [dict(lots[0], open_rate=95.0)]
        last = tb._portfolio_performance_series(lots, histories)["points"][-1]
        self.assertAlmostEqual(last["portfolio_pct"], round((120 / 95 - 1) * 100, 2))

    def test_entry_price_in_other_units_falls_back_to_close(self):
        # Londýnsky titul: yfinance v pencách, eToro v librách (100×) — bez
        # poistky by graf ukázal ~+12 000 %. Rovnako neupravená cena po splite.
        lots, histories = self.fixture()
        for rate in (1.0, 250.0):
            with self.subTest(rate=rate):
                last = tb._portfolio_performance_series([dict(lots[0], open_rate=rate)], histories)["points"][-1]
                self.assertAlmostEqual(last["portfolio_pct"], 20.0)

    def test_shadow_uses_same_amounts_and_dates(self):
        lots, histories = self.fixture()
        last = tb._portfolio_performance_series(lots, histories)["points"][-1]
        self.assertEqual(last["qqq_pct"], 31.25)
        self.assertEqual(last["spy_pct"], 12.75)

    def test_weekend_uses_next_trading_day(self):
        lots, histories = self.fixture()
        lots[1]["opened"] = date(2025, 1, 4)
        self.assertEqual(tb._portfolio_performance_series(lots, histories)["points"][-1]["portfolio_pct"], 20)

    def test_missing_history_reduces_coverage(self):
        lots, histories = self.fixture()
        histories["NET"] = histories["NET"][-1:]
        result = tb._portfolio_performance_series(lots, histories)
        self.assertEqual(result["coverage_pct"], 25)
        self.assertEqual(result["excluded"], ["NET"])
        self.assertEqual(result["lots"], 1)

    def test_account_two_never_included(self):
        positions = {a: {"data": [{"type": "Stock", "symbol": sym, "amount": 100,
                     "pnl": 0, "openDateTime": "2025-01-03"}]} for a, sym in [("1", "AMD"), ("2", "NET")]}
        with patch.object(tb, "_positions_cache", positions):
            self.assertEqual([l["symbol"] for l in tb._portfolio_benchmark_lots()], ["AMD"])

    def test_last_point_matches_benchmark_with_consistent_pnl(self):
        lots, histories = self.fixture()
        positions = [{**l, "type": "Stock", "openDateTime": l["opened"].isoformat()} for l in lots]
        with patch.object(tb, "_positions_cache", {"1": {"data": positions}}), \
             patch.object(tb, "_benchmark_cache", {"key": None, "ts": 0}), \
             patch.object(tb, "_benchmark_closes", side_effect=lambda s: histories[s]):
            benchmark = tb.get_portfolio_benchmark()
            last = tb._portfolio_performance_series(tb._portfolio_benchmark_lots(), histories)["points"][-1]
        self.assertAlmostEqual(last["portfolio_pct"], benchmark["portfolio_return_pct"], delta=0.05)
        self.assertAlmostEqual(last["qqq_pct"], benchmark["benchmarks"]["QQQ"]["return_pct"], delta=0.05)

    def test_nan_and_missing_sessions_are_safe(self):
        lots, histories = self.fixture()
        histories["AMD"][1] = (date(2025, 1, 6), float("nan"))
        result = tb._portfolio_performance_series(lots, histories)
        json.dumps(result, allow_nan=False)
        self.assertEqual(result["points"][1]["portfolio_pct"], 0)


class PortfolioDropsRegressionTests(unittest.TestCase):
    def frame(self, close=None, high=None):
        close = close or [100, 100, 110, 130, 120, 85]
        return pd.DataFrame({"Close": close, "High": high or [100, 100, 110, 150, 125, 90]},
                            index=pd.date_range("2026-01-02", periods=len(close), freq="W-FRI"))

    def endpoint(self, frames=None, holdings=None, threshold=15):
        frames = frames or {"FOUR": self.frame(), "QQQ": self.frame([100]*6, [100]*6)}
        with patch.object(tb, "_portfolio_drops_cache", {}), patch.object(tb, "_get_portfolio_holdings", return_value=holdings or {"FOUR": {}}), patch.object(tb, "_scanner_download_cached", side_effect=lambda ticker, period, interval: frames[ticker]), patch.object(tb, "load_dip_scores", return_value={}), patch.object(tb, "load_scanner_cache", return_value={}), patch.object(tb, "_assistant_solvency", return_value={}), patch.object(tb, "_assistant_solvency_verdict", return_value={"status": "unknown", "flag": False}):
            return tb.get_portfolio_drops(threshold=threshold)

    def test_rally_then_collapse_drawdown_beats_change(self):
        m = tb._portfolio_drop_metrics(self.frame())
        self.assertAlmostEqual(m["change_4w_pct"], -15)
        self.assertAlmostEqual(m["drawdown_4w_pct"], (85/150-1)*100)
        self.assertLess(m["drawdown_4w_pct"], m["change_4w_pct"])

    def test_window_is_current_week_plus_four_full_weeks(self):
        # 5 sviečok: prah 15 % je nameraný na tomto okne. 900 (6. od konca) je
        # mimo, 800 (5. od konca) v okne — pri 4-sviečkovom okne by vypadlo.
        m = tb._portfolio_drop_metrics(self.frame(high=[900, 800, 110, 120, 125, 150]))
        self.assertAlmostEqual(m["drawdown_4w_pct"], (85/800-1)*100)
        self.assertEqual(m["peak_week"], "2026-01-09")
        self.assertEqual(m["bars"], 6)

    def test_insufficient_has_no_numbers_and_is_listed(self):
        frame = self.frame().iloc[:5]
        m = tb._portfolio_drop_metrics(frame)
        self.assertIsNone(m["drawdown_4w_pct"])
        self.assertIsNone(m["change_4w_pct"])
        data = self.endpoint({"FOUR": frame, "QQQ": self.frame()})
        self.assertEqual(data["insufficient"], ["FOUR"])
        self.assertIsNone(data["rows"][0]["vs_qqq_pp"])

    def test_vs_qqq_subtracts_change(self):
        data = self.endpoint({"FOUR": self.frame(), "QQQ": self.frame([100,100,101,102,103,104], [100,100,101,102,103,104])})
        self.assertEqual(data["rows"][0]["vs_qqq_pp"], -19)

    def test_threshold_boundary_inclusive(self):
        data = self.endpoint({"FOUR": self.frame([100,100,100,100,100,85], [100]*6), "QQQ": self.frame()})
        self.assertTrue(data["rows"][0]["significant"])
        self.assertFalse(self.endpoint({"FOUR": self.frame([100,100,100,100,100,85.01], [100]*6), "QQQ": self.frame()})["rows"][0]["significant"])

    def test_sorted_deepest_first(self):
        data = self.endpoint({"A": self.frame([100]*6,[100]*6), "B": self.frame(), "QQQ": self.frame()}, {"A": {}, "B": {}})
        self.assertEqual([r["ticker"] for r in data["rows"]], ["B", "A"])

    def test_only_held_symbols(self):
        data = self.endpoint({"FOUR": self.frame(), "WATCH": self.frame(), "QQQ": self.frame()})
        self.assertEqual([r["ticker"] for r in data["rows"]], ["FOUR"])
        self.assertEqual(data["total"], 1)

    def test_nan_free_output(self):
        frame = self.frame(); frame.iloc[-2, frame.columns.get_loc("High")] = float("nan")
        data = self.endpoint({"FOUR": frame, "QQQ": frame}, {"FOUR": {"pnl_pct": float("nan")}})
        json.dumps(data, allow_nan=False)
        self.assertIsNone(data["rows"][0]["drawdown_4w_pct"])

    def test_settings_save_clears_drops_cache(self):
        class FakeRequest:
            async def json(self): return {"portfolio_drop_pct": 20}
        with patch.object(tb, "_portfolio_drops_cache", {("date",15): (0,{})}), patch.object(tb, "_atomic_write_json"), patch.object(tb, "_investor_view_cache", {}):
            result = asyncio.run(tb.save_dash_settings(FakeRequest()))
            self.assertEqual(result["settings"]["portfolio_drop_pct"], 20)
            self.assertEqual(tb._portfolio_drops_cache, {})

    def test_default_setting_and_limits(self):
        self.assertEqual(tb.DASH_SETTINGS_DEFAULTS["portfolio_drop_pct"], 15)
        self.assertEqual(tb._DASH_SETTINGS_LIMITS["portfolio_drop_pct"], (3,60))

    def test_saved_layout_without_drops_keeps_new_card(self):
        script = r"""
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const context = { TickerLruCache:Map,
  localStorage: {getItem: () => JSON.stringify([['plan','calendar'],['inbox','radar'],['ema200']])} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('frontend/js/scanner.js','utf8'), context);
vm.runInContext(`
  if (!SCANNER_AUX_DEFAULT_LAYOUT.flat().includes('drops')) throw Error('Missing default drops card');
  const result = getStoredScannerAuxLayout(['plan','calendar','inbox','radar','ema200','drops']);
  if (result.flat().length !== 6 || result[2].join(',') !== 'ema200,drops') throw Error('New card lost');
`, context);
"""
        result = subprocess.run(["node", "-e", script], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)


class DarkThemeRegressionTests(unittest.TestCase):
    def test_frontend_is_dark_only_and_preserves_glass_and_graphite_scopes(self):
        frontend = Path(__file__).resolve().parent / "frontend"
        for path in frontend.rglob("*"):
            if path.suffix in {".js", ".css", ".html", ".svg"}:
                with self.subTest(path=path):
                    self.assertNotRegex(path.read_text(encoding="utf-8"),
                                        r"light-mode|isLightMode|td_theme|theme-toggle-btn")
        css = (frontend / "dashboard.css").read_text(encoding="utf-8")
        self.assertIn(':where(html[data-variant="glass"] body) #hdr', css)
        self.assertIn('html[data-variant="glass"][data-graphite="1"] body[data-main-tab]', css)
        self.assertIn('id="graphite-charts-toggle"', (frontend / "trading_dashboard.html").read_text(encoding="utf-8"))


class NewsTitleTranslationRegressionTests(unittest.TestCase):
    titles = ["AMD reports results", "Intel raises guidance", "AAPL shares rise"]

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        now = tb._time_module.time()
        items = [{"title": title, "kind": "wire", "published": now - i}
                 for i, title in enumerate(self.titles)]
        (self.root / "portfolio_news_v2.json").write_text(
            json.dumps({"AMD": {"ts": now, "items": items, "error": None}}), encoding="utf-8")
        executor = ThreadPoolExecutor(max_workers=1)
        for patcher in (
            patch.object(tb, "DATA_ROOT", self.root),
            patch.object(tb, "_news_title_sk_executor", executor),
            patch.object(tb, "_portfolio_news_holdings", return_value=({"AMD": "AMD"}, {}, {})),
            patch.object(tb, "_get_portfolio_holdings", return_value={}),
            patch.multiple(tb, _news_title_sk_cache=None, _news_title_sk_future=None, _news_title_sk_retry_at=0.0,
                           _news_title_sk_provider_counts={"deepseek": 0, "gemini": 0}),
            patch.dict(tb.os.environ, {"GOOGLE_API_KEY": "test-gemini-key", "DEEPSEEK_API_KEY": ""}),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addCleanup(executor.shutdown)

    def news(self):
        response = tb.get_portfolio_news()
        return response["tickers"][0]["items"], response["title_sk_pending"]

    def wait_for_job(self):
        # A barrier on the single worker also works if a fast job already cleared its marker.
        tb._news_title_sk_executor.submit(lambda: None).result(timeout=8)

    @staticmethod
    def gemini_result(titles):
        return {"candidates": [{"content": {"parts": [{"text": json.dumps(titles)}]}}]}

    @staticmethod
    def deepseek_result(titles):
        return {"choices": [{"message": {"content": json.dumps({"titles": titles})}}]}

    @staticmethod
    def provider_response(url, payload, status=200):
        return tb.httpx.Response(status, json=payload, request=tb.httpx.Request("POST", url))

    def test_deepseek_is_primary_and_uses_json_object_without_sampling(self):
        fresh = ["AMD zverejňuje výsledky", "Intel zvyšuje výhľad", "Akcie AAPL rastú"]
        response = self.provider_response(tb.NEWS_TITLE_SK_DEEPSEEK_URL, self.deepseek_result(fresh))
        with patch.dict(tb.os.environ, {"DEEPSEEK_API_KEY": "test-deepseek-key"}), \
             patch.object(tb.httpx.AsyncClient, "post", return_value=response) as post:
            items, pending = self.news()
            self.assertTrue(pending)
            self.assertTrue(all("title_sk" not in item for item in items))
            self.wait_for_job()
            items, pending = self.news()
            self.assertFalse(pending)
            self.assertEqual([item["title_sk"] for item in items], fresh)
        post.assert_awaited_once()
        self.assertEqual(post.call_args.args, ("https://api.deepseek.com/chat/completions",))
        kwargs = post.call_args.kwargs
        self.assertEqual(kwargs["headers"], {"Authorization": "Bearer test-deepseek-key"})
        self.assertEqual(kwargs["timeout"], 45)
        self.assertNotIn("params", kwargs)
        body = kwargs["json"]
        self.assertEqual(body["model"], "deepseek-flash")
        self.assertEqual(body["response_format"], {"type": "json_object"})
        self.assertEqual(body["thinking"], {"type": "disabled"})
        self.assertGreater(body["max_tokens"], 0)
        self.assertTrue({"temperature", "top_p"}.isdisjoint(body))
        self.assertIn('{"titles": [', body["messages"][0]["content"])
        self.assertEqual(json.loads(body["messages"][0]["content"].splitlines()[-1]), self.titles)
        self.assertEqual(tb._news_title_sk_provider_counts, {"deepseek": 3, "gemini": 0})

    def test_disk_cache_and_ordered_batch_use_header_and_minimal_body(self):
        cached = "AMD zverejňuje výsledky"
        fresh = ["Intel zvyšuje výhľad", "Akcie AAPL rastú"]
        path = self.root / "news_title_sk.json"
        keys = [tb.hashlib.sha1(title.encode()).hexdigest() for title in self.titles]
        path.write_text(json.dumps({keys[0]: cached}), encoding="utf-8")
        response = self.provider_response(tb.NEWS_TITLE_SK_GEMINI_URL, self.gemini_result(fresh))
        with patch.object(tb.httpx.AsyncClient, "post", return_value=response) as post:
            items, pending = self.news()
            self.assertTrue(pending)
            self.assertEqual([item.get("title_sk") for item in items], [cached, None, None])
            self.wait_for_job()
            items, pending = self.news()
            self.assertFalse(pending)
            self.assertEqual([item["title"] for item in items], self.titles)
            self.assertEqual([item["title_sk"] for item in items], [cached, *fresh])
        post.assert_awaited_once()
        self.assertEqual(post.call_args.args, (
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",))
        kwargs = post.call_args.kwargs
        self.assertEqual(kwargs["headers"], {"x-goog-api-key": "test-gemini-key"})
        self.assertNotIn("params", kwargs)
        self.assertEqual(kwargs["timeout"], 45)
        body = kwargs["json"]
        self.assertEqual(set(body), {"contents", "generationConfig"})
        self.assertEqual(body["generationConfig"], {"responseMimeType": "application/json",
                                                   "thinkingConfig": {"thinkingLevel": "minimal"}})
        self.assertEqual(json.loads(body["contents"][0]["parts"][0]["text"].splitlines()[-1]), self.titles[1:])
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), dict(zip(keys, [cached, *fresh])))

    def test_deepseek_http_error_and_invalid_output_fall_back_to_gemini(self):
        fresh = ["Výsledky AMD", "Výhľad Intelu", "Akcie AAPL rastú"]
        url = tb.NEWS_TITLE_SK_DEEPSEEK_URL
        gemini = self.provider_response(tb.NEWS_TITLE_SK_GEMINI_URL, self.gemini_result(fresh))
        failures = (
            self.provider_response(url, {}, status=503),
            self.provider_response(url, self.deepseek_result(["", 42, "title"])),
        )
        for failure in failures:
            with self.subTest(status=failure.status_code), \
                 patch.dict(tb.os.environ, {"DEEPSEEK_API_KEY": "test-deepseek-key"}), \
                 patch.object(tb, "_news_title_sk_cache", {}), \
                 patch.object(tb.httpx.AsyncClient, "post", side_effect=[failure, gemini]) as post:
                self.assertTrue(self.news()[1])
                self.wait_for_job()
                items, pending = self.news()
                self.assertFalse(pending)
                self.assertEqual([item["title_sk"] for item in items], fresh)
                self.assertEqual([call.args[0] for call in post.await_args_list],
                                 [url, tb.NEWS_TITLE_SK_GEMINI_URL])
                self.assertEqual(tb._news_title_sk_retry_at, 0)
        self.assertEqual(tb._news_title_sk_provider_counts, {"deepseek": 0, "gemini": 6})

    def test_both_fail_use_originals_and_back_off_for_ten_minutes(self):
        deepseek = self.provider_response(tb.NEWS_TITLE_SK_DEEPSEEK_URL, self.deepseek_result([]))
        gemini = self.provider_response(tb.NEWS_TITLE_SK_GEMINI_URL, self.gemini_result(["Výsledky AMD"]))
        recovered = self.provider_response(tb.NEWS_TITLE_SK_DEEPSEEK_URL, self.deepseek_result(self.titles))
        with patch.dict(tb.os.environ, {"DEEPSEEK_API_KEY": "test-deepseek-key"}), \
             patch.object(tb.httpx.AsyncClient, "post", side_effect=[deepseek, gemini, recovered]) as post, \
             patch.object(tb._time_module, "monotonic") as clock:
            clock.return_value = 100
            self.assertTrue(self.news()[1])
            self.wait_for_job()
            for now in (100, 699):
                clock.return_value = now
                items, pending = self.news()
                self.assertFalse(pending)
                self.assertEqual([item["title"] for item in items], self.titles)
                self.assertTrue(all("title_sk" not in item for item in items))
            self.assertEqual([call.args[0] for call in post.await_args_list],
                             [tb.NEWS_TITLE_SK_DEEPSEEK_URL, tb.NEWS_TITLE_SK_GEMINI_URL])
            self.assertFalse((self.root / "news_title_sk.json").exists())
            clock.return_value = 700
            items, pending = self.news()
            self.assertTrue(pending)
            self.assertTrue(all("title_sk" not in item for item in items))
            self.wait_for_job()
            self.assertFalse(self.news()[1])
            self.assertEqual(post.await_count, 3)

    def test_gemini_has_its_own_timeout_after_deepseek_times_out(self):
        response = self.provider_response(tb.NEWS_TITLE_SK_GEMINI_URL, self.gemini_result(["Preklad"] * len(self.titles)))

        async def post(url, **kwargs):
            if url == tb.NEWS_TITLE_SK_DEEPSEEK_URL:
                await asyncio.Event().wait()
            return response

        with patch.dict(tb.os.environ, {"DEEPSEEK_API_KEY": "test-deepseek-key"}), \
             patch.object(tb, "NEWS_TITLE_SK_TIMEOUT_S", .05), \
             patch.object(tb.httpx.AsyncClient, "post", side_effect=post) as mocked_post:
            self.assertTrue(self.news()[1])
            self.wait_for_job()
            self.assertEqual([item["title_sk"] for item in self.news()[0]], ["Preklad"] * len(self.titles))
        self.assertEqual(mocked_post.await_count, 2)
        self.assertEqual(tb._news_title_sk_retry_at, 0)

    def test_no_key_skips_the_request(self):
        with patch.dict(tb.os.environ, {"GOOGLE_API_KEY": ""}), patch.object(tb.httpx.AsyncClient, "post") as post:
            items, pending = self.news()
            self.assertFalse(pending)
            self.assertTrue(all("title_sk" not in item for item in items))
        post.assert_not_called()

    def test_request_returns_pending_without_waiting_and_does_not_duplicate_job(self):
        release = threading.Event()

        async def wait_for_release(*args):
            if not release.wait(5):
                raise TimeoutError("Test did not release the Gemini response")
            return ["Preklad"] * len(self.titles), "gemini"

        with patch.object(tb, "_request_news_title_translations", side_effect=wait_for_release) as translate:
            try:
                items, pending = self.news()
                self.assertTrue(pending)
                self.assertTrue(all("title_sk" not in item for item in items))
                future = tb._news_title_sk_future
                self.assertFalse(future.done())
                self.assertTrue(self.news()[1])
                self.assertIs(tb._news_title_sk_future, future)
            finally:
                release.set()
                self.wait_for_job()
            items, pending = self.news()
            self.assertFalse(pending)
            self.assertEqual([item["title_sk"] for item in items], ["Preklad"] * len(self.titles))
        translate.assert_awaited_once()

    def test_job_cap_and_chunks_of_twenty(self):
        titles = [f"Headline {i}" for i in range(205)]

        async def translate(chunk, *_):
            return [f"Preklad {title}" for title in chunk], "gemini"

        with patch.object(tb, "_request_news_title_translations", side_effect=translate) as provider:
            self.assertEqual(tb._portfolio_news_title_translations([*titles, titles[0]]), ({}, True))
            self.wait_for_job()
            self.assertEqual([call.args[0] for call in provider.await_args_list],
                             [titles[i:i + 20] for i in range(0, 200, 20)])
            self.assertEqual(len(json.loads((self.root / "news_title_sk.json").read_text(encoding="utf-8"))), 200)
            cached, pending = tb._portfolio_news_title_translations(titles)
            self.assertEqual(list(cached), titles[:200])
            self.assertTrue(pending)
            self.wait_for_job()
            self.assertEqual(provider.await_args.args[0], titles[200:])
            self.assertFalse(tb._portfolio_news_title_translations(titles)[1])

    def test_first_chunk_is_available_while_next_runs_and_survives_failure(self):
        titles = [f"Headline {i}" for i in range(45)]
        next_chunk = threading.Event()
        release = threading.Event()

        async def translate(chunk, *_):
            if chunk[0] == titles[20]:
                next_chunk.set()
                release.wait(5)
                raise RuntimeError("Both providers failed")
            return [f"Preklad {title}" for title in chunk], "gemini"

        path = self.root / "news_title_sk.json"
        with patch.object(tb, "_request_news_title_translations", side_effect=translate) as provider:
            try:
                self.assertEqual(tb._portfolio_news_title_translations(titles), ({}, True))
                self.assertTrue(next_chunk.wait(5))
                cached, pending = tb._portfolio_news_title_translations(titles)
                self.assertTrue(pending)
                self.assertEqual(list(cached), titles[:20])
                disk = json.loads(path.read_text(encoding="utf-8"))
                self.assertEqual(list(disk.values()), list(cached.values()))
            finally:
                release.set()
                self.wait_for_job()
            self.assertEqual(tb._portfolio_news_title_translations(titles), (cached, False))
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), disk)
            self.assertEqual([call.args[0] for call in provider.await_args_list],
                             [titles[:20], titles[20:40]])

    def test_scrubs_both_provider_keys_and_bearer_values(self):
        with patch.dict(tb.os.environ, {"DEEPSEEK_API_KEY": "dk", "GOOGLE_API_KEY": "gk"}):
            self.assertEqual(tb._scrub_token("dk gk Authorization: Bearer opaque-token"),
                             "*** *** Authorization: Bearer ***")

    def test_frontend_keys_and_sentiment_payload_use_original_title(self):
        source = (Path(__file__).resolve().parent / "frontend/js/newsfeed.js").read_text(encoding="utf-8")
        original_key = "item.url || ('title:' + String(item.title || '').trim().toLowerCase())"
        self.assertEqual(source.count(original_key), 2)
        self.assertIn("const title = escHtml(item.title || '');", source)
        self.assertIn('data-news-title="${title}"', source)
        self.assertIn("item.title_sk || item.title", source)


class NewsTabRegressionTests(unittest.TestCase):
    def setUp(self):
        keys = patch.dict(tb.os.environ, {"DEEPSEEK_API_KEY": "", "GOOGLE_API_KEY": ""})
        keys.start()
        self.addCleanup(keys.stop)

    def item(self, title="Company news", published=None, source="Reuters", related=None, kind=None):
        row = {"title": title, "url": "https://example.com/news", "source": source,
               "published": published or tb._time_module.time(), "provider": "finnhub"}
        if related is not None:
            row["relatedTickers"] = related
        row["kind"] = kind or tb._news_kind(source, title)
        return row

    def test_news_kind_source_and_title_classification(self):
        for source in ("Zacks", "Simply Wall St."):
            self.assertEqual(tb._news_kind(source, "Company update"), "commentary")
        for source in ("Reuters", "MT Newswires", "PR Newswire"):
            self.assertEqual(tb._news_kind(source, "Company update"), "wire")
        self.assertEqual(tb._news_kind("Unknown Source", "Should You Buy X Stock Now"), "commentary")

    def test_selection_caps_three_orders_wire_then_newest_and_drops_old(self):
        now = 1_800_000_000
        rows = [self.item("old", now - 8*86400),
                self.item("commentary recent", now - 60, source="Example", kind="commentary"),
                self.item("wire older", now - 3600, kind="wire"),
                self.item("wire newest", now - 120, kind="wire")]
        selected = tb._select_ticker_news("ON", rows, now)
        self.assertEqual([row["title"] for row in selected], ["wire newest", "wire older", "commentary recent"])
        self.assertLessEqual(len(selected), 3)
        self.assertTrue(all(now-row["published"] <= 7*86400 for row in selected))

    def test_selection_prefers_focused_article_over_list_article(self):
        now = 1_800_000_000
        rows = [self.item("ON and more", now-30, related=["ON", "AMD", "NVDA"]),
                self.item("Focused ON", now-3600, related=["ON"]),
                self.item("Ticker second", now-10, related=["AMD", "ON"])]
        self.assertEqual([row["title"] for row in tb._select_ticker_news("ON", rows, now)], ["Focused ON"])

    def test_symbol_normalization_is_lookup_only(self):
        self.assertEqual(tb._normalize_news_symbol("ADI.US"), "ADI")
        self.assertEqual(tb._normalize_news_symbol("BRK.B"), "BRK-B")
        self.assertEqual(tb._normalize_news_symbol("RHM.DE"), "RHM.DE")

    def test_fetch_uses_normalized_symbol_and_returns_normalized_list(self):
        from unittest.mock import Mock
        response = Mock()
        response.json.return_value = {"news": [{"title": "ADI results", "link": "https://x.test", "publisher": "Reuters", "providerPublishTime": int(tb._time_module.time()), "relatedTickers": ["ADI"]}]}
        with patch.dict(tb.os.environ, {"FINNHUB_API_KEY": ""}), patch.object(tb.requests, "get", return_value=response) as get:
            items, error = tb._fetch_portfolio_ticker_news("ADI.US")
        self.assertIsNone(error)
        self.assertEqual(items[0]["title"], "ADI results")
        self.assertEqual(get.call_args.kwargs["params"]["q"], "ADI")

    def test_real_yahoo_shape_survives_cache_round_trip(self):
        """Cold fetch -> cache -> warm read must both return the article.
        (Cached items have relatedTickers stripped; re-selecting them dropped every Yahoo item.)"""
        now = tb._time_module.time()

        class _Resp:
            def raise_for_status(self): pass
            def json(self):
                return {"news": [{"title": "AMD to acquire lab for $8bn", "link": "https://example.com/a",
                                  "publisher": "Reuters", "providerPublishTime": int(now - 3600),
                                  "relatedTickers": ["AMD"]}]}

        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)),              patch.object(tb, "_portfolio_news_holdings", return_value=({"AMD": "AMD Inc"}, {}, {})),              patch.object(tb, "_get_portfolio_holdings", return_value={}),              patch.object(tb.requests, "get", return_value=_Resp()) as get:
            cold = tb.get_portfolio_news()
            warm = tb.get_portfolio_news()
        self.assertEqual(get.call_count, 1)
        for data in (cold, warm):
            self.assertEqual([r["ticker"] for r in data["tickers"]], ["AMD"])
            self.assertEqual(data["tickers"][0]["items"][0]["kind"], "wire")
            self.assertEqual(data["wire_count"], 1)

    def test_batch_budget_leaves_slow_ticker_due(self):
        import time as _t
        def fetch(sym):
            if sym == "SLOW": _t.sleep(1)
            return ([self.item(sym, _t.time()-60)], None)
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=({"FAST": "F", "SLOW": "S"}, {}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb, "_fetch_portfolio_ticker_news", side_effect=fetch), \
             patch.object(tb, "PORTFOLIO_NEWS_BATCH_BUDGET_S", 0.2):
            started = _t.monotonic()
            data = tb.get_portfolio_news()
            elapsed = _t.monotonic()-started
            cache = json.loads((Path(tmp)/"portfolio_news_v2.json").read_text(encoding="utf-8"))
        self.assertLess(elapsed, 1)
        self.assertIn("FAST", [row["ticker"] for row in data["tickers"]])
        self.assertNotIn("SLOW", cache)

    def test_cache_atomic_and_seven_day_cutoff(self):
        now = tb._time_module.time()
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=({"OLD": "Old", "NEW": "New"}, {}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={}):
            entries = {"OLD": {"ts": now, "items": [self.item("expired", now-8*86400)], "error": None},
                       "NEW": {"ts": now, "items": [self.item("fresh", now-60)], "error": None}}
            (Path(tmp)/"portfolio_news_v2.json").write_text(json.dumps(entries), encoding="utf-8")
            with patch.object(tb.requests, "get") as get:
                data = tb.get_portfolio_news()
            get.assert_not_called()
            self.assertEqual([row["ticker"] for row in data["tickers"]], ["NEW"])
            self.assertEqual(data["without_news"], ["OLD"])
            self.assertFalse(list(Path(tmp).glob("*.tmp")))

    def test_order_has_wire_then_amount_then_name(self):
        now = tb._time_module.time()
        holdings = {"ALOW": "Zulu", "B": "Beta", "C": "Alpha"}
        cache = {sym: {"ts": now, "items": [self.item(sym, now-100, kind=kind)], "error": None}
                 for sym, kind in (("ALOW", "wire"), ("B", "commentary"), ("C", "wire"))}
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=(holdings, {}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={"ALOW": {"amount": 500}, "B": {"amount": 900}, "C": {"amount": 500}}):
            (Path(tmp)/"portfolio_news_v2.json").write_text(json.dumps(cache), encoding="utf-8")
            result = tb.get_portfolio_news()
        self.assertEqual([row["ticker"] for row in result["tickers"]], ["C", "ALOW", "B"])
        self.assertEqual(result["wire_count"], 2)

    def test_titles_in_loss_come_first_biggest_usd_loss_on_top(self):
        now = tb._time_module.time()
        holdings = {sym: sym for sym in ("WIN", "SMALL", "BIG", "BRK.B")}
        cache = {sym: {"ts": now, "items": [self.item(sym, now-100, kind="wire")], "error": None}
                 for sym in holdings}
        positions = {"WIN": {"amount": 9000, "pnl": 800},
                     "SMALL": {"amount": 60000, "pnl": -30},   # huge position, tiny loss: must NOT beat BIG
                     "BIG": {"amount": 5000, "pnl": -400},     # -8 %, biggest $ loss
                     "BRK-B": {"amount": 1000, "pnl": -100}}   # symbol normalisation must still match
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)),              patch.object(tb, "_portfolio_news_holdings", return_value=(holdings, {}, {})),              patch.object(tb, "_get_portfolio_holdings", return_value=positions):
            (Path(tmp)/"portfolio_news_v2.json").write_text(json.dumps(cache), encoding="utf-8")
            result = tb.get_portfolio_news()
        self.assertEqual([r["ticker"] for r in result["tickers"]], ["BIG", "BRK.B", "SMALL", "WIN"])
        by = {r["ticker"]: r for r in result["tickers"]}
        self.assertEqual(by["BIG"]["pnl"], -400.0)
        self.assertEqual(by["BIG"]["pnl_pct"], -8.0)

    def test_holdings_are_processed_stock_only_both_accounts_deduplicated(self):
        ram = {"1": {"data": [{"symbol": "on", "type": "Stock", "name": "Onsemi"},
                              {"symbol": "SPY", "type": "ETF"}]}}
        disk = {"data": [{"symbol": "ON", "type": "Stock"},
                 {"symbol": "NU", "type": "Stock", "name": "Nu"}]}
        with patch.object(tb, "_positions_cache", ram), patch.object(tb, "cache_read", return_value=disk):
            self.assertEqual(tb._portfolio_news_holdings(), ({"ON": "Onsemi", "NU": "Nu"}, {}, {}))

    def test_crypto_holdings_and_amounts_from_both_processed_accounts(self):
        ram = {"1": {"data": [
            {"symbol": " eth ", "type": "Crypto", "name": "Ethereum", "amount": 100, "pnl": -20},
            {"symbol": "SOL", "type": "Stock", "name": "Sol Stock"},
            {"symbol": "SPY", "type": "ETF"},
        ]}}
        disk = {"data": [
            {"symbol": "ETH", "type": "Crypto", "amount": 50, "pnl": 5},
            {"symbol": "SOL", "type": "Crypto", "name": "Solana", "amount": 100, "pnl": 10},
            {"symbol": "BTC", "type": "CFD"},
        ]}
        with patch.object(tb, "_positions_cache", ram), patch.object(tb, "cache_read", return_value=disk):
            stocks, crypto, totals = tb._portfolio_news_holdings()
        self.assertEqual(stocks, {"SOL": "Sol Stock"})
        self.assertEqual(crypto, {"ETH": "Ethereum", "SOL": "Solana"})
        self.assertEqual(totals, {"ETH": {"amount": 150, "pnl": -15}, "SOL": {"amount": 100, "pnl": 10}})

    def test_crypto_rss_parser_extracts_items_and_skips_bad_dates(self):
        xml = b'''<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item><title><![CDATA[Bitcoin & Ethereum update]]></title><link>https://example.com/1</link>
        <pubDate>Sat, 05 Dec 2026 14:30:00 +0200</pubDate></item>
  <item><title>Invalid date</title><link>https://example.com/2</link><pubDate>not a date</pubDate></item>
  <item><title>Missing URL</title><pubDate>Sat, 05 Dec 2026 12:30:00 GMT</pubDate></item>
</channel></rss>'''
        self.assertEqual(tb._parse_crypto_news_rss(xml, "Decrypt"), [{
            "title": "Bitcoin & Ethereum update", "url": "https://example.com/1", "source": "Decrypt",
            "published": datetime(2026, 12, 5, 12, 30, tzinfo=timezone.utc).timestamp(),
            "provider": "rss", "kind": "wire",
        }])
        with self.assertRaises(ValueError):
            tb._parse_crypto_news_rss(b"<html/>", "Decrypt")

    def test_crypto_matches_whole_names_and_aliases_or_uppercase_symbol_at_least_three_chars(self):
        for title, symbol, name, expected in (
            ("Updates for tHE gRaPh", "GRT", "The Graph", True),
            # Production false positive 2026-12-06: name override replaces eToro's "Curve".
            ("Google to block elliptic curve certificates", "CRV",
             tb.CRYPTO_NEWS_NAME_OVERRIDES["CRV"], False),
            ("Curve Finance pool drained", "CRV", tb.CRYPTO_NEWS_NAME_OVERRIDES["CRV"], True),
            ("The graphics update", "GRT", "The Graph", False),
            ("GRT/USD gains", "GRT", "The Graph", True),
            ("grt moves", "GRT", "The Graph", False),
            ("grt moves", "GRT", "GRT", False),
            ("AGRT jumps", "GRT", "The Graph", False),
            ("OP jumps", "OP", "Optimism", False),
            ("What is optimism?", "OP", "Optimism", True),
            ("OP jumps", "OP", "OP", False),
            ("iota launches", "MIOTA", "Miota", True),
            ("iotas launches", "MIOTA", "Miota", False),
            ("IOTAcoin launches", "MIOTA", "Miota", False),
            ("tron launches", "TRX", "TRX", True),
            ("Bitcoin rises", "BTC", "BTC", True),
            ("ethereum rises", "ETH", "ETH", True),
            ("sushi upgrades its exchange", "SUSHI", "Sushi", True),
        ):
            with self.subTest(title=title, symbol=symbol):
                self.assertEqual(tb._crypto_news_matches(title, symbol, name), expected)

    def test_crypto_feeds_fetch_once_and_yahoo_queries_names_without_related_filter(self):
        from email.utils import formatdate
        from unittest.mock import Mock

        now = tb._time_module.time()
        rss = f"""<rss><channel><item><title>Bitcoin and TRX update</title>
        <link>https://example.com/shared</link><pubDate>{formatdate(now - 60, usegmt=True)}</pubDate>
        </item></channel></rss>""".encode()

        def fetch(url, **kwargs):
            response = Mock()
            if url == "https://cointelegraph.com/rss":
                response.content = rss
            elif url == "https://decrypt.co/feed":
                response.content = b"<rss><channel/></rss>"
            elif url == "https://query2.finance.yahoo.com/v1/finance/search":
                response.json.return_value = {"news": [
                    {"title": "Bitcoin and TRX update", "link": "https://example.com/shared",
                     "providerPublishTime": int(now - 60), "relatedTickers": ["AMD"]},
                    {"title": "A new development", "link": "https://example.com/yahoo",
                     "providerPublishTime": now - 20, "relatedTickers": ["AMD"]},
                    {"title": "Old update", "link": "https://example.com/old",
                     "providerPublishTime": now - 8 * 86400},
                    {"title": "Third update", "link": "https://example.com/third",
                     "providerPublishTime": now - 30},
                    {"title": "Fourth update", "link": "https://example.com/fourth",
                     "providerPublishTime": now - 300},
                ] if kwargs["params"]["q"] == "Bitcoin" else []}
            else:
                self.fail(f"Unexpected provider {url}")
            return response

        holdings = ({"AMD": "AMD"}, {"BTC": "Bitcoin", "TRX": "TRON"},
                    {"BTC": {"amount": 300, "pnl": 0}, "TRX": {"amount": 200, "pnl": -10}})
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=holdings), \
             patch.object(tb, "_get_portfolio_holdings", return_value={"AMD": {"amount": 50, "pnl": 5}}), \
             patch.object(tb, "_fetch_portfolio_ticker_news", return_value=([self.item("AMD news", now-5)], None)) as stock, \
             patch.object(tb.requests, "get", side_effect=fetch) as get:
            cold = tb.get_portfolio_news()
            warm = tb.get_portfolio_news()
        stock.assert_called_once_with("AMD")
        self.assertEqual(get.call_count, 3)
        calls_by_url = [call.args[0] for call in get.call_args_list]
        self.assertEqual(calls_by_url.count("https://cointelegraph.com/rss"), 1)
        self.assertEqual(calls_by_url.count("https://decrypt.co/feed"), 1)
        # Yahoo by name only for unambiguous coins ("TRON" returned the Tron Inc. stock).
        self.assertCountEqual([call.kwargs["params"]["q"] for call in get.call_args_list if "params" in call.kwargs],
                              ["Bitcoin"])
        for payload in (cold, warm):
            trx, btc, amd = payload["tickers"]
            self.assertEqual([row["ticker"] for row in (trx, btc, amd)], ["TRX", "BTC", "AMD"])
            self.assertEqual([row["asset_type"] for row in (trx, btc, amd)], ["crypto", "crypto", "stock"])
            self.assertEqual((trx["amount"], trx["pnl"], trx["pnl_pct"]), (200, -10, -5))
            self.assertEqual([item["url"] for item in btc["items"]],
                             ["https://example.com/yahoo", "https://example.com/third", "https://example.com/shared"])
            self.assertEqual(btc["items"][-1]["source"], "Cointelegraph")

    def test_crypto_failed_sources_keep_last_good_items_and_retry_independently(self):
        now = tb._time_module.time()
        cached_rss = {**self.item("Bitcoin update", now - 100, source="Cointelegraph"), "provider": "rss"}
        cached_yahoo = {**self.item("Yahoo Bitcoin update", now - 60), "provider": "yahoo",
                        "url": "https://example.com/yahoo"}
        saved = {"_crypto": {
            "rss": {"Cointelegraph": {"items": [cached_rss], "ts": now - 21601, "error": None},
                    "Decrypt": {"items": [], "ts": now, "error": None}},
            "yahoo": {"BTC": {"items": [cached_yahoo], "ts": now - 21601, "error": None}},
        }}
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=({}, {"BTC": "Bitcoin"}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb._time_module, "time", return_value=now) as clock, \
             patch.object(tb.requests, "get", side_effect=tb.requests.Timeout) as get:
            path = Path(tmp) / "portfolio_news_v2.json"
            path.write_text(json.dumps(saved), encoding="utf-8")
            for timestamp in (now, now + 3599):
                clock.return_value = timestamp
                result = tb.get_portfolio_news()
                self.assertEqual([item["title"] for item in result["tickers"][0]["items"]],
                                 ["Yahoo Bitcoin update", "Bitcoin update"])
                self.assertEqual(result["errors"], 2)
            self.assertEqual(get.call_count, 2)
            clock.return_value = now + 3600
            tb.get_portfolio_news()
            self.assertEqual(get.call_count, 4)
            self.assertNotIn("https://decrypt.co/feed", [call.args[0] for call in get.call_args_list])
            persisted = json.loads(path.read_text(encoding="utf-8"))["_crypto"]
        self.assertEqual(persisted["rss"]["Cointelegraph"]["items"], [cached_rss])
        self.assertEqual(persisted["yahoo"]["BTC"]["items"], [cached_yahoo])

    def test_failed_refresh_retains_last_good_items_and_uses_error_retry_window(self):
        now = tb._time_module.time()
        old = self.item("Still useful", now-300)
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=({"ON": "Onsemi"}, {}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb, "_fetch_portfolio_ticker_news", return_value=([], "offline")) as fetch:
            path = Path(tmp)/"portfolio_news_v2.json"
            path.write_text(json.dumps({"ON": {"ts": 1, "items": [old], "error": None}}), encoding="utf-8")
            result = tb.get_portfolio_news()
            tb.get_portfolio_news()
            saved = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(result["tickers"][0]["items"][0]["title"], "Still useful")
        self.assertEqual(result["errors"], 1)
        self.assertEqual(saved["ON"]["items"][0]["title"], "Still useful")

    def test_cache_refresh_uses_atomic_writer(self):
        now = tb._time_module.time()
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=({"ON": "Onsemi"}, {}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb, "_fetch_portfolio_ticker_news", return_value=([self.item("fresh", now-10)], None)), \
             patch.object(tb, "_atomic_write_json", wraps=tb._atomic_write_json) as atomic_write:
            (Path(tmp)/"portfolio_news_v2.json").write_text(json.dumps({"ON": {"ts": 1, "items": [], "error": None}}), encoding="utf-8")
            tb.get_portfolio_news()
            atomic_write.assert_called_once()
            self.assertTrue((Path(tmp)/"portfolio_news_v2.json").exists())
            self.assertFalse(list(Path(tmp).glob("*.tmp")))

    def test_endpoint_does_not_call_etoro_proxy(self):
        now = tb._time_module.time()
        with tempfile.TemporaryDirectory() as tmp, patch.object(tb, "DATA_ROOT", Path(tmp)), \
             patch.object(tb, "_portfolio_news_holdings", return_value=({"ON": "Onsemi"}, {}, {})), \
             patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb.ETORO_PROXY_SESSION, "get", side_effect=AssertionError("endpoint must not use eToro")) as proxy_get:
            (Path(tmp)/"portfolio_news_v2.json").write_text(json.dumps({"ON": {"ts": now, "items": [self.item("Fresh", now-1)], "error": None}}), encoding="utf-8")
            result = tb.get_portfolio_news()
        proxy_get.assert_not_called()
        self.assertEqual(result["tickers"][0]["ticker"], "ON")

class EtoroProxySecurityRegressionTests(unittest.TestCase):
    """Exercise the local handler only; no eToro request leaves this process."""

    @classmethod
    def setUpClass(cls):
        cls.server = ep.ThreadingHTTPServer(("127.0.0.1", 0), ep.ProxyHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def _request(self, method, path, token=True, body=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=2)
        headers = {ep.PROXY_TOKEN_HEADER: ep.ETORO_PROXY_TOKEN} if token else {}
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        response.read()
        headers = dict(response.getheaders())
        connection.close()
        return response.status, headers

    def test_token_is_required_and_responses_do_not_advertise_cors(self):
        status, headers = self._request("GET", "/accounts", token=False)
        self.assertEqual(status, 401)
        self.assertFalse(any(key.lower().startswith("access-control-") for key in headers))

    def test_keys_are_rejected_without_token(self):
        status, _headers = self._request("GET", "/keys", token=False)
        self.assertEqual(status, 401)

    def test_only_watchlist_items_writes_are_forwarded(self):
        forwarded = []

        def fake_proxy(handler, url, method="GET", body=None, extra_headers=None, account=None):
            forwarded.append((url, method))
            handler.send_response(204)
            handler.end_headers()

        with patch.object(ep.ProxyHandler, "_proxy", fake_proxy):
            status, _headers = self._request("POST", "/etoro/trading/orders")
            self.assertEqual(status, 403)
            self.assertEqual(forwarded, [])
            status, headers = self._request("POST", "/etoro/watchlists/123/items")
            self.assertEqual(status, 204)
            self.assertEqual(forwarded, [(f"{ep.BASE}/watchlists/123/items", "POST")])
            self.assertFalse(any(key.lower().startswith("access-control-") for key in headers))


    def test_watchlist_delete_forwards_item_body(self):
        forwarded = []
        payload = b'[{"itemId":42,"itemType":"Instrument"}]'

        def fake_proxy(handler, url, method="GET", body=None, **kwargs):
            forwarded.append((url, method, body))
            handler.send_response(204)
            handler.end_headers()

        with patch.object(ep.ProxyHandler, "_proxy", fake_proxy):
            status, _ = self._request("DELETE", "/etoro/watchlists/123/items?account=2", body=payload)
            self.assertEqual(status, 204)
            self.assertEqual(forwarded, [(f"{ep.BASE}/watchlists/123/items", "DELETE", payload)])
            self.assertEqual(self._request("DELETE", "/etoro/trading/orders", body=payload)[0], 403)
            self.assertEqual(self._request("DELETE", "/etoro/watchlists/123/items", token=False, body=payload)[0], 401)
            self.assertEqual(len(forwarded), 1)


class IchimokuFutureRegressionTests(unittest.TestCase):
    @staticmethod
    def _frame(n=100, freq="D"):
        index = pd.date_range("2025-01-01", periods=n, freq=freq)
        close = pd.Series(range(n), index=index, dtype=float) + 100.0
        return pd.DataFrame({
            "Open": close - 0.5,
            "High": close + 2.0,
            "Low": close - 2.0,
            "Close": close,
            "Volume": 1000,
        }, index=index)

    def test_projects_raw_tail_26_periods_past_last_candle(self):
        df = self._frame()
        points = tb._ichimoku_future_points(df)
        self.assertEqual(len(points), 26)
        self.assertEqual(points[0][0], df.index[-1] + pd.Timedelta(days=1))
        self.assertEqual(points[-1][0], df.index[-1] + pd.Timedelta(days=26))
        self.assertTrue(all(ts > df.index[-1] for ts, _sa, _sb in points))

        _tenkan, _kijun, raw_a, raw_b = tb._ichimoku_raw_spans(df)
        self.assertAlmostEqual(points[0][1], float(raw_a.iloc[-26]))
        self.assertAlmostEqual(points[0][2], float(raw_b.iloc[-26]))
        self.assertAlmostEqual(points[-1][1], float(raw_a.iloc[-1]))
        self.assertAlmostEqual(points[-1][2], float(raw_b.iloc[-1]))

        _t, _k, shifted_a, shifted_b, _chikou = tb.calc_ichimoku(df)
        pd.testing.assert_series_equal(shifted_a, raw_a.shift(26))
        pd.testing.assert_series_equal(shifted_b, raw_b.shift(26))

    def test_too_short_frame_returns_empty_list(self):
        self.assertEqual(tb._ichimoku_future_points(self._frame(n=20)), [])

    def test_infers_weekly_spacing_from_index(self):
        df = self._frame(freq="W-MON")
        points = tb._ichimoku_future_points(df)
        self.assertEqual(len(points), 26)
        self.assertEqual(points[0][0], df.index[-1] + pd.Timedelta(weeks=1))
        self.assertEqual(points[-1][0], df.index[-1] + pd.Timedelta(weeks=26))


class ScannerTableSortRegressionTests(unittest.TestCase):
    def test_missing_values_are_last_in_both_directions(self):
        module_path = Path(__file__).parent / "frontend" / "js" / "scanner-table-sort.js"
        script = """
const sort = require(process.argv[1]);
const rows = [
  {id: 'missing-null', value: null},
  {id: 'high', value: 20},
  {id: 'missing-label', value: 'n/a'},
  {id: 'low', value: 5},
];
const asc = sort.sortRows(rows, row => row.value, 'number', 'asc').map(row => row.id);
const desc = sort.sortRows(rows, row => row.value, 'number', 'desc').map(row => row.id);
process.stdout.write(JSON.stringify({asc, desc}));
"""
        completed = subprocess.run(
            ["node", "-e", script, str(module_path)],
            check=True,
            capture_output=True,
            text=True,
        )
        result = json.loads(completed.stdout)
        self.assertEqual(result["asc"], ["low", "high", "missing-null", "missing-label"])
        self.assertEqual(result["desc"], ["high", "low", "missing-null", "missing-label"])


class ChartLiveAndMarkerRegressionTests(unittest.TestCase):
    """Pure chart helpers: live OHLC must not regress and markers must be binned."""

    @staticmethod
    def _js_functions(path, names):
        source = Path(path).read_text(encoding="utf-8")
        functions = []
        for name in names:
            match = re.search(rf"^(?:async )?function {name}\(.*?^}}", source, re.S | re.M)
            assert match, f"{name}() sa nenašla"
            functions.append(match.group(0))
        return "\n".join(functions)

    def test_live_candle_keeps_peak_and_rolls_at_interval_boundary(self):
        script = self._js_functions("frontend/js/live.js", [
            "liveIntervalMs", "liveCandleBucketStart", "liveChartTimeFromMs", "updateLiveCandle",
        ]) + """
let candle = {time: 1000, open: 100, high: 110, low: 90, close: 100};
candle = updateLiveCandle(candle, 120, 1000001, '1m').candle;
candle = updateLiveCandle(candle, 105, 1000002, '1m').candle;
const rolled = updateLiveCandle(candle, 130, 1060000, '1m');
process.stdout.write(JSON.stringify({candle, rolled}));
"""
        result = subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["candle"]["high"], 120)
        self.assertEqual(payload["candle"]["low"], 90)
        self.assertTrue(payload["rolled"]["rolled"])
        self.assertEqual(payload["rolled"]["candle"],
                         {"time": 1060, "open": 130, "high": 130, "low": 130, "close": 130})

    def test_trade_is_binned_to_its_daily_candle_not_the_next_one(self):
        script = self._js_functions("frontend/js/charts.js", ["binMarkerTime"]) + """
const day = 24 * 60 * 60 * 1000;
const points = [1, 2, 3].map(d => ({time: d * 86400, ms: d * day}));
process.stdout.write(JSON.stringify({
  onDayTwo: binMarkerTime(2 * day + (14 * 60 + 35) * 60 * 1000, points),
  before: binMarkerTime(day - 1, points), after: binMarkerTime(4 * day, points),
}));
"""
        result = subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)
        payload = json.loads(result.stdout)
        self.assertEqual(payload["onDayTwo"], 2 * 86400)
        self.assertIsNone(payload["before"])
        self.assertIsNone(payload["after"])


    def test_marker_calendar_boundaries_single_bar_and_gaps(self):
        script = self._js_functions("frontend/js/charts.js", [
            "chartTimeToMs", "timeToDateKey", "parseEtoroOpenMs", "binMarkerTime", "resolveMarkerTime",
        ]) + """
const assert = require('node:assert/strict');
const months = ['2026-01-01','2026-02-01','2026-03-01'].map(time => ({time}));
assert.equal(resolveMarkerTime({openDateTime:'2026-03-30T12:00:00Z'}, months, '1mo'), '2026-03-01');
assert.equal(resolveMarkerTime({openDateTime:'2026-04-01T00:00:00Z'}, months, '1mo'), null);
assert.equal(resolveMarkerTime({openDateTime:'2024-02-29T12:00:00Z'}, [{time:'2024-02-01'}], '1mo'), '2024-02-01');
assert.equal(resolveMarkerTime({openDateTime:'2026-09-01T14:35:00Z'}, [{time:'2026-09-01'}], '1d'), '2026-09-01');
assert.equal(resolveMarkerTime({openDateTime:'2026-09-05T12:00:00Z'}, [{time:'2026-09-04'},{time:'2026-09-07'}], '1d'), null);
assert.equal(resolveMarkerTime({openDate:'2026-09-03'}, [{time:'2026-08-31'}], '1wk'), '2026-08-31');
const base = Date.parse('2026-09-01T14:00:00Z') / 1000;
for (const [interval, seconds] of Object.entries({'1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'12h':43200})) {
  const bar = [{time:base}];
  assert.equal(resolveMarkerTime({openDateTime:new Date((base+seconds-1)*1000).toISOString()}, bar, interval), base);
  assert.equal(resolveMarkerTime({openDateTime:new Date((base+seconds)*1000).toISOString()}, bar, interval), null);
}
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_live_dispatch_uses_quote_time_and_rejects_old_quotes(self):
        script = """
const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
const updates=[];
class Clock extends Date { static now(){ return Date.parse('2026-09-05T12:00:00Z'); } }
const panel={id:'p',querySelector:s=>s==='.p-sym'?{value:'AAPL'}:s==='.interval-sel'?{value:'1d'}:{}};
const grid={children:[panel],classList:{contains:()=>false}};
const c={Date:Clock,console,watchlist:[],activeMainTab:'charts',setTimeout:()=>1,
  instrumentIdCache:{AAPL:1},fmtPrice:String,updateChartLiveBadges:()=>{},portfolioLiveAggregateIndex:()=>new Map(),
  etoroPositions:[],portState:{},portfolioAccountData:{},
  registry:{p:{indicators:{ha:false},_chartData:[{time:'2026-09-04',open:100,high:110,low:90,close:100}],
    candleSeries:{update:x=>updates.push(x)}}},
  document:{getElementById:id=>id==='grid'?grid:null}};
vm.createContext(c);
vm.runInContext(fs.readFileSync('frontend/js/live.js','utf8'),c);
function tick(date,last) {
  c.quote={date,last};
  vm.runInContext('wsLivePrices[1]=quote;onLivePriceUpdate(1);flushLivePriceUpdates()',c);
}
tick('2026-09-04T20:00:00Z',120);
tick('2026-09-04T20:00:01Z',105);
assert.equal(updates.length,2);
assert.equal(updates[1].time,'2026-09-04');
assert.equal(updates[1].high,120);
tick('2026-09-07T13:30:00Z',130);
assert.equal(updates[2].time,'2026-09-07');
tick('2026-09-04T20:00:02Z',999);
tick(null,999);
tick('invalid',999);
assert.equal(updates.length,3);
c.registry.p.indicators.ha=true;
tick('2026-09-07T13:31:00Z',140);
assert.equal(updates.length,3);
assert.equal(vm.runInContext("updateLiveCandle({time:'2026-09-07'}, 1, Date.parse('2026-09-04'), '1d')",c),null);
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_live_ticks_are_batched_and_portfolio_totals_run_once(self):
        # 2026-12-05: každý WS tick prepočítaval celé Portfólio (~75 ms) a v staršej
        # karte to zahltilo hlavné vlákno — <select> sa otváral aj 10 s.
        script = """
const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
const calls={totals:0,rows:0,header:0,summary:0,filtered:0,valuation:0}; let timers=0;
const positions=[{symbol:'AAPL',instrumentId:1},{symbol:'MSFT',instrumentId:'2'}];
const snapshot={positions,orders:[]};
const c={Date,console,watchlist:[],activeMainTab:'portfolio',registry:{},instrumentIdCache:{},
  setTimeout:()=>{timers++;return 1;},
  etoroPositions:positions,portfolioAccountData:{'1':snapshot},
  portState:{p1:{view:'ticker',data:snapshot}},
  estimatePositionLivePnl:()=>{calls.valuation++;return 0;},valuationPriceForDirection:()=>100,
  document:{getElementById:()=>null},portfolioLiveAggregateIndex:()=>new Map(),
  recalcPortfolioLiveSummary:()=>{},updatePortfolioSummaryDom:()=>calls.summary++,
  updatePortfolioTickerRowsDom:(pid,s,syms,rows)=>{assert.equal(syms.size,2);assert.ok(rows);calls.rows++;},
  updatePortfolioOrderRowsDom:()=>{},
  getFilteredPositions:()=>{calls.filtered++;return [];},
  updatePortfolioTotalsDom:()=>calls.totals++,updateHeaderEquities:()=>calls.header++};
vm.createContext(c);
vm.runInContext(fs.readFileSync('frontend/js/live.js','utf8'),c);
let t=0;
for (let i=0;i<30;i++) for (const id of [1,2]) {
  c.q={last:100+i,date:new Date(Date.UTC(2026,11,4,15,0,t++)).toISOString(),id};
  vm.runInContext('wsLivePrices[q.id]=q;onLivePriceUpdate(q.id)',c);
}
assert.equal(timers,1);
vm.runInContext('flushLivePriceUpdates()',c);
assert.deepEqual(calls,{totals:1,rows:1,header:1,summary:1,filtered:1,valuation:2});
// Skryté Portfólio sa nepatchuje (pri prepnutí sa prekreslí celé), hlavička áno.
c.activeMainTab='charts';
c.q={last:200,date:new Date(Date.UTC(2026,11,4,16)).toISOString(),id:1};
vm.runInContext('wsLivePrices[q.id]=q;onLivePriceUpdate(q.id);flushLivePriceUpdates()',c);
assert.deepEqual(calls,{totals:1,rows:1,header:2,summary:1,filtered:1,valuation:3});
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_live_charts_skip_hidden_views_and_catch_up_from_latest_quote(self):
        script = """
const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
let indexes=0, badges=0, painted=0, predictive=0;
const aggregate = new Map();
const candle = {time:'2026-12-04',open:100,high:100,low:100,close:100};
const panel = id=>({id,querySelector:s=>s==='.p-sym'?{value:'AAPL'}:{value:'1d'}});
const grid = {children:[panel('a'),panel('b')],classList:{contains:()=>false}};
const dock = {classList:{contains:name=>name==='tab-hidden'}};
const ids={grid,'chart-dock':dock,tickerInput:{value:'AAPL'}};
const c={watchlist:[],etoroPositions:[],portState:{},portfolioAccountData:{},activeMainTab:'portfolio',
  registry:{a:{_chartData:[{...candle}],candleSeries:{update:()=>painted++}},
            b:{_chartData:[{...candle}],candleSeries:{update:()=>painted++}}},
  instrumentIdCache:{AAPL:1},document:{getElementById:id=>ids[id]},setTimeout:()=>1,fmtPrice:String,
  pc_lastData:{ticker:'AAPL',daily_candles:[{...candle}]},
  pc_dailySeries:{update:()=>predictive++},pc_dailyMainSeries:null,
  portfolioLiveAggregateIndex:()=>{indexes++;return aggregate;},
  updateChartLiveBadges:(id,index)=>{assert.equal(index,aggregate);badges++;}};
vm.createContext(c);
vm.runInContext(fs.readFileSync('frontend/js/live.js','utf8'),c);
const run=code=>vm.runInContext(code,c);
run("wsLivePrices[1]={last:110,date:'2026-12-04T15:00:00Z'};onLivePriceUpdate(1);flushLivePriceUpdates()");
assert.deepEqual([indexes,badges,painted,predictive],[0,0,0,0]);
c.activeMainTab='charts';
run('refreshVisibleLiveCharts()');
assert.deepEqual([indexes,badges,painted,predictive],[1,2,2,0]);
run("wsLivePrices[1]={last:112,date:'2026-12-04T16:00:00Z'};onLivePriceUpdate(1);flushLivePriceUpdates()");
assert.deepEqual([indexes,badges,painted,predictive],[2,4,4,0]);
c.activeMainTab='predictive';
run('refreshVisibleLiveCharts()');
assert.equal(predictive,1);
assert.equal(c.pc_lastData.daily_candles[0].close,112);
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_ws_reconciliation_deduplicates_and_keeps_shared_consumers(self):
        script = """
const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
const sent=[], nodes={p:'PANEL', dock:'DOCK', verdict:'VERDICT', tickerInput:'ANALYTICS'};
const c={crypto:{randomUUID:()=> 'test'}, socket:{readyState:1,send:msg=>sent.push(JSON.parse(msg))},
  registry:{p:{},dock:{},verdict:{}}, watchlist:[{symbol:'WATCH',instrumentId:'2'}],
  portState:{main:{data:{positions:[{symbol:'HELD',instrumentId:3,type:'Stock'}]}}},
  portfolioAccountData:{'2':{orders:[{symbol:'PENDING',instrumentId:4,type:'Crypto'}]}},
  instrumentIdCache:{PANEL:1,DOCK:5,VERDICT:6,ANALYTICS:7},
  cacheInstrumentId:(sym,id)=>{ if(sym)c.instrumentIdCache[sym]=id; },
  document:{getElementById:id=>({value:nodes[id],querySelector:()=>({value:nodes[id]})})}};
vm.createContext(c);
vm.runInContext(fs.readFileSync('frontend/js/live.js','utf8'),c);
const run=code=>vm.runInContext(code,c);
run(`etoroWs=socket; wsAuthenticated=true;
  etoroPositionsAll['2']=[{symbol:'ETF',instrumentId:8,type:'ETF'}];
  etoroOrdersAll['1']=[{symbol:'LIMIT',instrumentId:9,type:'Stock'}];
  wsSubscribe('1'); wsSubscribe(1);`);
assert.equal(sent.length,1);
run('reconcileWsSubscriptions()');
assert.equal(sent.length,2);
assert.deepEqual(sent[1].data.topics.sort(),[2,3,4,5,6,7,8,9].map(n=>'instrument:'+n));
run(`wsLivePrices[1]={last:100}; lastAppliedQuoteMs[1]=123; _livePending.add(1);
  delete registry.p; reconcileWsSubscriptions();`);
assert.deepEqual(sent[2],{id:'test',operation:'Unsubscribe',data:{topics:['instrument:1']}});
assert.equal(sent.length,3);
assert.equal(run('wsSubscribed.has(1) || 1 in wsLivePrices || 1 in lastAppliedQuoteMs || _livePending.has(1)'),false);
run('wsSubscribeAll()');
assert.equal(sent[3].operation,'Subscribe');
assert.deepEqual(sent[3].data.topics.sort(),sent[1].data.topics);
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_removed_chart_aborts_load_and_paginated_history(self):
        script = self._js_functions("frontend/js/charts.js", [
            "loadChart", "loadOlderChartData", "removePanel",
        ]) + """
const assert=require('node:assert/strict');
const registry={}, inputs={'.p-sym':{value:'AAA'},'.interval-sel':{value:'1d'}};
const panel={querySelector:s=>inputs[s],remove(){}};
const document={getElementById:()=>panel};
const API='', CHART_INITIAL_BARS=300, CHART_HISTORY_PAGE=300, activeAccount='1', activePanelId=null;
let maximizedPanelId=null;
const scheduleWsReconciliation=()=>{}, applyChartPortfolioFlag=()=>{}, ensureHoldingsForChartFlags=()=>{},
  getActiveIndicators=()=>'', ohlcvBatchKey=()=>'', ohlcvBatchTake=()=>null, saveLayout=()=>{}, scheduleSidebarRender=()=>{};
let requests=[], touches=0;
const fetch=async (url,{signal})=>({
  ok:true,json:()=>new Promise(resolve=>requests.push({resolve,signal})),
});
const wsSubscribe=()=>touches++, cacheInstrumentId=()=>touches++;
(async()=>{
  const r={loadSeq:0,indicators:{},panelAbortController:new AbortController(),
    _rawChartData:[{time:100}],hasMoreHistory:true,
    mainChart:{remove(){},timeScale(){touches++;}},ro:{disconnect(){}}};
  registry.p=r;
  const load=loadChart('p',{silent:true});
  const history=loadOlderChartData('p');
  await Promise.resolve();
  assert.equal(requests.length,2);
  removePanel('p');
  assert.ok(requests.every(request=>request.signal.aborted));
  // Simulate a body resolving despite abort, after the id has been recreated.
  registry.p={loadSeq:r.loadSeq};
  for (const request of requests) request.resolve({instrumentId:123,data:[{time:50}],hasMore:false});
  await Promise.all([load,history]);
  assert.equal(touches,0);
  assert.equal(r.hasMoreHistory,true);
})().catch(e=>{console.error(e);process.exitCode=1});
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_stale_snapshot_overrides_recent_timestamp_and_recovers(self):
        script = """
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const c={API:'',console,stale:true,setTimeout:()=>1,clearTimeout:()=>{}};
c.fetch=async()=>({ok:true,json:async()=>({stale:c.stale,positions:[],orders:[]})});
vm.createContext(c);
vm.runInContext(fs.readFileSync('frontend/js/live.js','utf8'),c);
(async()=>{
  vm.runInContext("etoroPositionsFetchedAt['1']=Date.now()",c);
  await vm.runInContext("loadPositionsForAccount('1',true)",c);
  assert.equal(vm.runInContext("positionsStale('1')",c),true);
  c.stale=false;
  await vm.runInContext("loadPositionsForAccount('1',true)",c);
  assert.equal(vm.runInContext("positionsStale('1')",c),false);
})().catch(e=>{console.error(e);process.exitCode=1});
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_portfolio_refresh_clears_chart_stale_flag(self):
        script = self._js_functions("frontend/js/portfolio.js", ["loadPortData"]) + """
const assert=require('node:assert/strict');
const s={account:'1'};
const API='', etoroPositionsStale={'1':true}, etoroPositionsAll={}, etoroOrdersAll={},
      etoroPositionsFetchedAt={}, portfolioAccountData={};
const getPortState=()=>s, renderPortPanel=()=>{},preparePortfolioSnapshot=()=>{},
      rememberLiveInstruments=()=>{},hydrateOrderRates=async()=>{},updateHeaderEquities=()=>{},
      scheduleWsReconciliation=()=>{};
let stale=false;
const fetch=async()=>({ok:true,json:async()=>({stale,positions:[],orders:[]})});
(async()=>{
  await loadPortData('main',true);
  assert.equal(etoroPositionsStale['1'],false);
  const freshAt=etoroPositionsFetchedAt['1'];
  stale=true;
  await loadPortData('main',true);
  assert.equal(etoroPositionsStale['1'],true);
  assert.equal(etoroPositionsFetchedAt['1'],freshAt);
})().catch(e=>{console.error(e);process.exitCode=1});
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)


class SignalsLogRegressionTests(unittest.TestCase):
    def setUp(self):
        last_day = pd.Timestamp.now("UTC").tz_localize(None).normalize() - pd.Timedelta(days=1)
        dates = pd.date_range(end=last_day, periods=25)
        self.bars = pd.DataFrame(
            {"Open": 100.0, "High": 102.0, "Low": 99.0, "Close": 101.0, "Volume": 1000},
            index=dates,
        )
        self.day = str(last_day.date())
        self.details = {"trend": "up"}

    def test_checklist_keeps_signals_written_after_its_initial_read(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(tb, "SIGNALS_LOG", Path(tmp) / "signals.json"), \
             patch.object(tb, "SIGNALS_ARCHIVE", Path(tmp) / "archive.json"):
            old_day = str(self.bars.index[-2].date())
            tb._merge_save_signals_log({"SCAN": {old_day: {"score": 70}}})

            def download(*_args):
                tb._merge_save_signals_log({
                    "OTHER": {self.day: {"score": 80}},
                    "SCAN": {old_day: {"context": {"regime": "concurrent"}}},
                })
                return self.bars

            with patch.object(tb, "_read_scanner_daily_cache", return_value=None), \
                 patch.object(tb, "_yf_download_cached", side_effect=download), \
                 patch.object(tb, "score_signal_day", return_value=(90, self.details)), \
                 patch.object(tb, "signal_qualifies", return_value=True), \
                 patch.object(tb, "build_signal_context", return_value=None):
                result = tb.run_checklist("SCAN")
            self.assertIsNone(result["results"][0]["error"])
            saved = tb.load_signals_log()
            self.assertEqual(saved["OTHER"][self.day], {"score": 80})
            self.assertEqual(saved["SCAN"][old_day], {"score": 70, "context": {"regime": "concurrent"}})
            self.assertEqual(saved["SCAN"][self.day]["score"], 90)

    def test_chart_saves_only_new_entries_or_new_context(self):
        context = {"regime": {"label": "Trend"}}
        entry = {"score": 90, "tier": "strong", "close": 101.0, "context": context}
        saved = {"TEST": {str(stamp.date()): dict(entry) for stamp in self.bars.index[5:]}}
        pred = {"composite": 0.1, "open": 100, "close": 101, "high": 102, "low": 99,
                "signals": {"atr": {"value": 2}}}
        with patch.object(tb, "_yf_download_cached", return_value=self.bars), \
             patch.object(tb, "load_signals_log", return_value=saved), \
             patch.object(tb, "load_weights_log", return_value={}), \
             patch.object(tb, "run_backtest_cached", return_value={}), \
             patch.object(tb, "predict_next_candle", return_value=pred), \
             patch.object(tb, "_etoro_display_candles", return_value=None), \
             patch.object(tb, "_earnings_next_date", return_value=None), \
             patch.object(tb, "build_signal_representation_comparison", return_value={}), \
             patch.object(tb, "score_signal_day", return_value=(90, self.details)), \
             patch.object(tb, "signal_qualifies", return_value=True), \
             patch.object(tb, "ENABLE_SIGNAL_CONTEXT_BACKFILL", True), \
             patch.object(tb, "build_signal_context", return_value=context), \
             patch.object(tb, "_merge_save_signals_log") as merge:
            result = tb.get_chart("TEST", detail="basic")
            self.assertEqual(len(result["daily_buy_signals"]), len(saved["TEST"]))
            merge.assert_not_called()

            del saved["TEST"][self.day]["context"]
            tb.get_chart("TEST", detail="basic")
            merge.assert_called_once_with({"TEST": {self.day: {"context": context}}})
            merge.reset_mock()

            del saved["TEST"][self.day]
            tb.get_chart("TEST", detail="basic")
            changed, = merge.call_args.args
            self.assertEqual(set(changed["TEST"]), {self.day})
            self.assertEqual(changed["TEST"][self.day]["context"], context)


class DashboardPerformanceRegressionTests(unittest.TestCase):
    def test_sidebar_updates_coalesce_on_the_next_frame(self):
        script = ChartLiveAndMarkerRegressionTests._js_functions(
            "frontend/js/watchlist.js", ["scheduleSidebarRender"]
        ) + """
const assert=require('node:assert/strict');
let sidebarRenderFrame=null, callback, requests=0, renders=0;
const requestAnimationFrame=fn=>{callback=fn; return ++requests;};
const renderSidebar=()=>renders++;
for (let i=0;i<40;i++) scheduleSidebarRender();
assert.equal(requests,1);
assert.equal(renders,0);
callback();
assert.equal(renders,1);
scheduleSidebarRender();
assert.equal(requests,2);
callback();
assert.equal(renders,2);
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_verdict_cache_is_lru_and_preserves_expiry(self):
        script = """
const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
let now=1000, charts=0;
const input={value:''}, content={};
const c={Date:{now:()=>now},window:{location:{hostname:'localhost'}},
  localStorage:{getItem:()=>null,setItem(){}},
  document:{getElementById:id=>({verdictTickerInput:input,verdictContent:content})[id]},
  pc_lastData:null,_marketCtx:{},loadMarketContext:async()=>{},
  fetch:async url=>{if(url.startsWith('/api/chart?')) charts++;return {ok:true,json:async()=>({})};}};
vm.createContext(c);
for (const name of ['core','verdict']) vm.runInContext(fs.readFileSync('frontend/js/'+name+'.js','utf8'),c);
const run=code=>vm.runInContext(code,c);
run(`loadVerdictBuildData=async()=>{};
  renderInvestorVerdict=renderTrendVerdict=buildInvestorVerdict=buildTrendVerdict=()=>{};`);
const load=async sym=>{input.value=sym;await run('loadVerdict()');};
(async()=>{
  for(let i=0;i<30;i++) await load('T'+i);
  await load('T0');
  assert.equal(charts,30);
  await load('T30');
  assert.equal(run("verdictCache.size"),30);
  assert.equal(run("verdictCache.has('T1')"),false);
  assert.equal(run("verdictCache.has('T0')"),true);
  now+=600001;
  await load('T0');
  assert.equal(charts,32);
})().catch(error=>{console.error(error);process.exitCode=1;});
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_market_breadth_retry_has_one_timer_and_stops_when_hidden_or_ready(self):
        script = """
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
let seq=0, fetches=0, ready=false;
const timers=new Map();
const c={activeMainTab:'scanner',TickerLruCache:Map,
  localStorage:{getItem:()=>null},
  document:{hidden:false,getElementById:()=>null},
  setTimeout:fn=>{timers.set(++seq,fn); return seq;},
  clearTimeout:id=>timers.delete(id),
  fetch:async()=>{fetches++;return {ok:true,json:async()=>({breadth:{above_ema50_pct:ready?51:null}})};}};
vm.createContext(c);
vm.runInContext(fs.readFileSync('frontend/js/scanner.js','utf8'),c);
const run=code=>vm.runInContext(code,c);
(async()=>{
  await Promise.all([run('loadMarketContext(true)'),run('loadMarketContext(true)')]);
  assert.equal(fetches,1);
  assert.equal(timers.size,1);
  c.activeMainTab='verdict';
  run('syncMarketBreadthRetry()');
  assert.equal(timers.size,0);
  c.activeMainTab='scanner';
  run('syncMarketBreadthRetry()');
  assert.equal(timers.size,1);
  c.document.hidden=true;
  run('syncMarketBreadthRetry()');
  assert.equal(timers.size,0);
  c.document.hidden=false;
  run('syncMarketBreadthRetry()');
  assert.equal(timers.size,1);
  ready=true;
  await run('loadMarketContext(true)');
  assert.equal(timers.size,0);
  assert.equal(fetches,2);
})().catch(error=>{console.error(error);process.exitCode=1;});
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_live_sort_leaves_rows_with_unchanged_rank_in_place(self):
        script = ChartLiveAndMarkerRegressionTests._js_functions(
            "frontend/js/portfolio.js", ["reorderPortRowsIfSorted"]
        ) + """
const assert=require('node:assert/strict');
const moved=[], measured=[];
const nodes=['A','B','C','D'].map(key=>({key,style:{},
  getAttribute:()=> 'main-'+key,
  get nextElementSibling(){return nodes[nodes.indexOf(this)+1]||null;},
  getBoundingClientRect(){measured.push(key);return {top:nodes.indexOf(this)*10};}}));
const tbody={querySelectorAll:()=>nodes,insertBefore(row,next){
  moved.push(row.key);
  nodes.splice(nodes.indexOf(row),1);
  nodes.splice(next?nodes.indexOf(next):nodes.length,0,row);
},addEventListener(){},removeEventListener(){}};
const document={getElementById:()=>({querySelector:()=>({parentElement:tbody})})};
const setTimeout=()=>1,clearTimeout=()=>{};
const sort=keys=>reorderPortRowsIfSorted('main',{},keys.map(symbol=>({symbol})));
sort(['A','B','C','D']);
assert.deepEqual(moved,[]);
assert.deepEqual(measured,[]);
sort(['A','C','B','D']);
assert.deepEqual(nodes.map(node=>node.key),['A','C','B','D']);
assert.deepEqual(moved,['B']);
assert.deepEqual([...new Set(measured)].sort(),['B','C']);
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_scanner_replaces_the_resize_observer_on_rerender(self):
        script = ChartLiveAndMarkerRegressionTests._js_functions(
            "frontend/js/scanner.js", ["setupScannerAuxDragAndDrop"]
        ) + """
const assert=require('node:assert/strict');
let scannerAuxResizeObserver=null;
const observed=[], disconnected=[];
const window={_scannerAuxResizeBound:true}, getScannerAuxColumnCount=()=>3;
class ResizeObserver {
  observe(grid){this.grid=grid;observed.push(grid);}
  disconnect(){disconnected.push(this.grid);}
}
const oldGrid={addEventListener(){}}, newGrid={addEventListener(){}};
setupScannerAuxDragAndDrop(oldGrid);
setupScannerAuxDragAndDrop(newGrid);
assert.deepEqual(observed,[oldGrid,newGrid]);
assert.deepEqual(disconnected,[oldGrid]);
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_live_portfolio_cell_queries_are_scoped_to_the_table_container(self):
        script = ChartLiveAndMarkerRegressionTests._js_functions(
            "frontend/js/portfolio.js", ["updatePortfolioTickerRowsDom", "updatePortfolioOrderRowsDom"]
        ) + """
const assert=require('node:assert/strict');
const cells={};
const container={querySelectorAll:s=>[cells[s]??={}]};
const document={getElementById:id=>{assert.equal(id,'port-inner-main');return container;}};
const fmtPortVal=String, portWeeklyPct=()=>2;
const row={symbol:'AAA',currentRate:11,pnl:4,amount:20};
const order={symbol:'AAA',orderId:1,currentRate:11,rate:12};
const state={view:'ticker',data:{positions:[row],orders:[order]}};
updatePortfolioTickerRowsDom('main',state,new Set(['AAA']),[row,{symbol:'BBB'}]);
updatePortfolioOrderRowsDom('main',state,new Set(['AAA']));
assert.equal(Object.keys(cells).length,7);
assert.equal(cells['[data-port-cell="main-AAA-currentRate"]'].innerHTML,'11');
assert.equal(cells['[data-port-order-current="main-AAA-1"]'].textContent,'11.0000');
"""
        subprocess.run(["node", "-e", script], check=True, capture_output=True, text=True)

    def test_dip_import_parses_in_a_worker_thread(self):
        class FakeRequest:
            async def body(self):
                return b"xlsx"

        async def import_on_event_loop():
            loop_thread = threading.get_ident()

            def parse(raw, filename):
                self.assertNotEqual(threading.get_ident(), loop_thread)
                self.assertEqual((raw, filename), (b"xlsx", "dip.xlsx"))
                return {"_meta": {"count": 3, "filename": filename}}

            with patch.object(tb, "parse_dip_ranking_xlsx", side_effect=parse), \
                 patch.object(tb, "save_dip_scores") as save, \
                 patch.object(tb, "_prepare_scanner_daily_cache", return_value=["AAA"]), \
                 patch.object(tb, "start_roic_fundamentals_enrichment"):
                result = await tb.import_dip_scores(FakeRequest(), "dip.xlsx")
                save.assert_called_once()
            self.assertEqual(result["count"], 3)
            self.assertEqual(result["daily_cache_cold"], ["AAA"])

        asyncio.run(import_on_event_loop())

    def test_sector_file_is_parsed_once_then_reloaded_on_mtime_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "_ticker_sectors.json"
            now = datetime.now(timezone.utc).isoformat()
            entries = {f"T{i}": {"etf": "XLK", "industry": "Technology",
                                  "exchange": "NASDAQ", "fetched_at": now} for i in range(60)}
            tb._atomic_write_json(path, entries)
            original_read = Path.read_text
            reads = []

            def count_reads(target, *args, **kwargs):
                if target == path:
                    reads.append(target)
                return original_read(target, *args, **kwargs)

            with patch.object(tb, "SECTOR_CACHE_FILE", path), \
                 patch.object(Path, "read_text", count_reads), \
                 patch.object(tb.requests, "get") as get:
                for sym in entries:
                    self.assertEqual(tb._ticker_sector_etf(sym), ("XLK", "Technology"))
                    self.assertEqual(tb._ticker_sector_etf_cached_only(sym), ("XLK", "Technology"))
                self.assertEqual(tb.get_ticker_exchanges("T0", limit=0), {"exchanges": {"T0": "NASDAQ"}})
                self.assertEqual(len(reads), 1)
                stamp = path.stat().st_mtime_ns
                entries["T0"].update(etf="XLV", industry="Pharma")
                tb._atomic_write_json(path, entries)
                tb.os.utime(path, ns=(stamp, stamp + 1_000_000_000))
                self.assertEqual(tb._ticker_sector_etf_cached_only("T0"), ("XLV", "Pharma"))
                self.assertEqual(len(reads), 2)
                get.assert_not_called()
                get.return_value.json.return_value = {"finnhubIndustry": "Technology", "exchange": "NASDAQ"}
                with patch.dict("os.environ", {"FINNHUB_API_KEY": "test-key"}):
                    self.assertEqual(tb._ticker_sector_etf("NEW"), ("XLK", "Technology"))
                    self.assertEqual(tb._ticker_sector_etf_cached_only("NEW"), ("XLK", "Technology"))
                get.assert_called_once()
                self.assertEqual(len(reads), 2)


class HistoryExportRegressionTests(unittest.TestCase):
    @staticmethod
    def _run_js(body):
        source = ChartLiveAndMarkerRegressionTests._js_functions("frontend/js/portfolio.js", [
            "csvCellSk", "fmtMoney", "historyTypeMatches", "historyGroupBySymbol",
            "historyViewRows", "historyExportRows", "historyStatusHtml", "historySummaryFor",
            "compareHistoryRows", "renderHistoryView", "exportHistoryCSV",
        ])
        source += ChartLiveAndMarkerRegressionTests._js_functions("frontend/js/core.js", [
            "tickerDestinationUrl", "tickerLinkAttrs",
        ])
        harness = """
let clockMs = globalThis.Date.parse('2026-09-05T10:00:00Z');
class Date extends globalThis.Date {
  constructor(...args) { super(...(args.length ? args : [clockMs])); }
  static now() { return clockMs; }
}
const store = {};
const localStorage = {getItem:key=>store[key]??null,setItem:(key,value)=>{store[key]=value;}};
const HIST_TYPE_KEY='type', HIST_GROUP_KEY='group', HIST_TYPES=[['all','All'],['stock','Stock']];
const API='', historyEl={innerHTML:''};
let historyData=null, historyLoadSeq=0, historySort={key:'netProfit',dir:-1}, activeAccount='2';
let payload={}, fetchCount=0, failed=false;
const fetch=async()=>{fetchCount++;return {ok:!failed,status:502,json:async()=>payload};};
const escHtml=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmtPrice=value=>String(value);
const downloads=[];
let pendingBlob;
class Blob { constructor(parts){ this.text=parts.join(''); } }
const URL={createObjectURL:blob=>{pendingBlob=blob;return 'blob:test';},revokeObjectURL:()=>{}};
const document={
  getElementById:id=>id==='main-history'?historyEl:null,
  createElement:()=>({click(){downloads.push({name:this.download,text:pendingBlob.text});}})
};
const trades=[
  {symbol:'AAA',name:'A;"quoted"',type:'Stock',netProfit:-10,investment:100,positionId:1,isBuy:true},
  {symbol:'BBB',type:'Stock',netProfit:30,investment:100,positionId:2,isBuy:false},
  {symbol:'AAA',type:'Stock',netProfit:50,investment:100,positionId:3,isBuy:true},
  {symbol:'BTC',type:'Crypto',netProfit:100,investment:100,positionId:4,isBuy:true}
];
"""
        result = subprocess.run(
            ["node", "-e", harness + source + "\n(async()=>{\n" + body +
             "\n})().catch(e=>{console.error(e);process.exitCode=1;});"],
            check=True, capture_output=True, text=True,
        )
        return json.loads(result.stdout)

    def test_detailed_export_matches_filtered_and_grouped_order(self):
        result = self._run_js("""
const rows=trades.filter(t=>historyTypeMatches(t,'stock'));
const original=JSON.stringify(rows);
const descending=historyExportRows(rows).map(t=>t.positionId);
const grouped=historyExportRows(rows,true).map(t=>t.positionId);
historySort.dir=1;
const ascending=historyExportRows(rows).map(t=>t.positionId);
console.log(JSON.stringify({descending,grouped,ascending,unchanged:JSON.stringify(rows)===original}));
""")
        self.assertEqual(result["descending"], [3, 2, 1])
        self.assertEqual(result["grouped"], [3, 1, 2])
        self.assertEqual(result["ascending"], [1, 2, 3])
        self.assertTrue(result["unchanged"])

    def test_partial_csv_marks_filename_and_rows_without_losing_trade_fields(self):
        result = self._run_js("""
store.type='stock';store.group='symbol';
historyData={trades,truncated:true,account:'2',loadedAt:'2026-09-05T10:00:00.000Z',minDate:'2026-01-01',maxDate:'2026-09-05'};
activeAccount='1';
exportHistoryCSV();
console.log(JSON.stringify(downloads[0]));
""")
        self.assertIn("account_2_", result["name"])
        self.assertTrue(result["name"].endswith("_INCOMPLETE.csv"))
        self.assertTrue(result["text"].startswith("\ufeff"))
        rows = list(csv.DictReader(io.StringIO(result["text"].lstrip("\ufeff")), delimiter=";"))
        self.assertEqual([r["Position ID"] for r in rows], ["3", "1", "2"])
        self.assertEqual(rows[1]["Name"], 'A;"quoted"')
        for row in rows:
            self.assertEqual(row["Incomplete history"], "YES")
            self.assertEqual(row["History loaded at"], "2026-09-05T10:00:00.000Z")
            self.assertEqual(row["Account"], "2")
            self.assertIn("Open Time", row)
            self.assertIn("Close Time", row)
            self.assertIn("Trailing SL", row)

    def test_successful_reload_changes_timestamp_but_sort_does_not(self):
        result = self._run_js("""
payload={trades,truncated:true};
await renderHistoryView();
const loadedAt=historyData.loadedAt;
const partial=historyEl.innerHTML.includes('history-incomplete') && historyEl.innerHTML.includes('history-summary-scope');
clockMs+=60000;historySort.dir=1;
await renderHistoryView(false);
const same=loadedAt===historyData.loadedAt && fetchCount===1;
clockMs+=60000;payload={trades,truncated:false};
await renderHistoryView(true);
exportHistoryCSV();
console.log(JSON.stringify({partial,same,newTime:historyData.loadedAt!==loadedAt,
  complete:!historyEl.innerHTML.includes('history-incomplete'),csv:downloads[0]}));
""")
        self.assertTrue(result["partial"])
        self.assertTrue(result["same"])
        self.assertTrue(result["newTime"])
        self.assertTrue(result["complete"])
        self.assertNotIn("_INCOMPLETE", result["csv"]["name"])
        rows = list(csv.DictReader(io.StringIO(result["csv"]["text"].lstrip("\ufeff")), delimiter=";"))
        self.assertTrue(all(r["Incomplete history"] == "NO" for r in rows))

    def test_empty_partial_history_keeps_warning_and_disables_export(self):
        result = self._run_js("""
payload={trades:[],truncated:true};
await renderHistoryView();
const warning=historyEl.innerHTML.includes('history-incomplete');
const disabled=historyEl.innerHTML.includes('onclick="exportHistoryCSV()" disabled');
const loadedAt=historyData.loadedAt;
exportHistoryCSV();
clockMs+=60000;failed=true;
await renderHistoryView(true);
console.log(JSON.stringify({warning,disabled,downloads:downloads.length,keptTimestamp:historyData.loadedAt===loadedAt}));
""")
        self.assertTrue(result["warning"])
        self.assertTrue(result["disabled"])
        self.assertEqual(result["downloads"], 0)
        self.assertTrue(result["keptTimestamp"])


class SignalScoringRegressionTests(unittest.TestCase):
    """C2 (RSI<45) prekrýva C4 (z<=-1.5) na 100 % — zmerané na 1559 z 1559 dní.
    Bez tejto poistky by sa dvojité počítanie mohlo ticho vrátiť."""

    @staticmethod
    def _row(close, ema20, kijun, rsi, ema10, open_):
        return pd.Series({
            "Close": close, "Open": open_, "ema20": ema20, "ichi_kijun": kijun,
            "rsi": rsi, "Volume": 1.0, "vol_ma": 1.0, "ema10": ema10, "atr": 1.0,
        })

    def test_c2_not_counted_when_c4_fires(self):
        score, details = tb.score_signal_day(
            self._row(100, 130, 130, 30, 131, 101), -2.0)
        # C4 páli, RSI je nízke — ale skóre musí byť 1, nie 2
        self.assertTrue(details["zscore_dip"])
        self.assertTrue(details["rsi_pullback"], "c2 sa má hlásiť pravdivo")
        self.assertEqual(score, 1)

    def test_c2_still_counts_without_c4(self):
        # Odstrániť C2 úplne bolo MERANE horšie — smie sa len prestať dublovať.
        score, details = tb.score_signal_day(
            self._row(100, 100, 100, 30, 101, 101), 0.0)
        self.assertTrue(details["ema_kijun_touch"])
        self.assertTrue(details["rsi_pullback"])
        self.assertFalse(details["zscore_dip"])
        self.assertEqual(score, 2)

    def test_c1_c3_without_oversold_is_not_a_signal(self):
        # Jediná kombinácia so skóre 2 bez akejkoľvek prepredanosti: cena pri
        # EMA20 + zelená sviečka s objemom. V pravidle na nákup prepadu to nie
        # je dip, ale naháňanie momenta — zmerané n=97, win 45.4 %, medián −1.69 %.
        details = {"ema_kijun_touch": True, "rsi_pullback": False,
                   "bull_volume": True, "zscore_dip": False, "trend": "up"}
        self.assertFalse(tb.signal_qualifies(2, details))

    def test_score_two_with_oversold_still_qualifies(self):
        for flag in ("rsi_pullback", "zscore_dip"):
            details = {"ema_kijun_touch": True, "bull_volume": True,
                       "rsi_pullback": False, "zscore_dip": False, "trend": "up"}
            details[flag] = True
            self.assertTrue(tb.signal_qualifies(2, details), flag)
        # prah ostáva v platnosti
        self.assertFalse(tb.signal_qualifies(1, {"zscore_dip": True}))


class CacheRegressionTests(unittest.TestCase):
    def setUp(self):
        tb._BACKTEST_CACHE.clear()
        tb._YF_CACHE.clear()

    @staticmethod
    def _frame(offset):
        index = pd.date_range("2026-01-05", periods=4, freq="W-MON")
        return pd.DataFrame({
            "Open": [10 + offset, 11 + offset, 12 + offset, 13 + offset],
            "High": [11 + offset, 12 + offset, 13 + offset, 14 + offset],
            "Low": [9 + offset, 10 + offset, 11 + offset, 12 + offset],
            "Close": [10.5 + offset, 11.5 + offset, 12.5 + offset, 13.5 + offset],
            "Volume": [100, 110, 120, 130],
        }, index=index)

    def test_backtest_cache_isolated_by_market_data(self):
        calls = []

        def fake_backtest(df, weights=None):
            calls.append(float(df["Close"].iloc[-1]))
            return {"last_close": calls[-1]}

        with patch.object(tb, "run_backtest", side_effect=fake_backtest):
            first = tb.run_backtest_cached(self._frame(0), tb.DEFAULT_WEIGHTS)
            second = tb.run_backtest_cached(self._frame(100), tb.DEFAULT_WEIGHTS)
            repeated = tb.run_backtest_cached(self._frame(0), tb.DEFAULT_WEIGHTS)

        self.assertNotEqual(first, second)
        self.assertEqual(first, repeated)
        self.assertEqual(len(calls), 2)

    def test_scanner_ohlcv_download_does_not_fill_memory_cache(self):
        frame = self._frame(0)
        with patch.object(tb.yf, "download", return_value=frame):
            result = tb._yf_download_cached("AAPL", "6mo", "1d", prefer_massive=False, retain_in_memory=False)
        self.assertEqual(len(result), len(frame))
        self.assertNotIn(("AAPL", "6mo", "1d"), tb._YF_CACHE)

    def test_atomic_cache_survives_concurrent_writes(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            path = Path(tmp_dir) / "shared"
            with ThreadPoolExecutor(max_workers=8) as pool:
                list(pool.map(lambda value: tb.cache_write(path, {"value": value}), range(40)))
            payload = tb.cache_read(path)
            self.assertIsInstance(payload, dict)
            self.assertIn(payload["value"], range(40))
            self.assertFalse(list(Path(tmp_dir).glob("*.tmp")))

    def test_watchlist_preserves_added_timestamp(self):
        items = tb._normalize_watchlist_items([
            {"symbol": "aapl", "addedAt": "2026-07-11T09:00:00Z"},
        ])
        self.assertEqual(items[0]["symbol"], "AAPL")
        self.assertEqual(items[0]["addedAt"], "2026-07-11T09:00:00Z")

    def test_holdings_snapshot_exposes_pending_order_symbols(self):
        cached = {"1": {"data": [], "orders": [{"symbol": "MSFT"}]}, "2": {"data": [], "orders": [{"symbol": "AAPL"}]}}
        with patch.object(tb, "_positions_cache", cached), patch.object(tb, "_get_portfolio_holdings", return_value={}):
            payload = tb.get_portfolio_holdings()
        self.assertEqual(payload["order_symbols"], ["AAPL", "MSFT"])


class Institutional13FRegressionTests(unittest.TestCase):
    def test_stream_parser_aggregates_targets_and_ignores_other_cusips(self):
        header = (
            "ACCESSION_NUMBER\tINFOTABLE_SK\tNAMEOFISSUER\tTITLEOFCLASS\tCUSIP\tFIGI\t"
            "VALUE\tSSHPRNAMT\tSSHPRNAMTTYPE\tPUTCALL\tINVESTMENTDISCRETION\t"
            "OTHERMANAGER\tVOTING_AUTH_SOLE\tVOTING_AUTH_SHARED\tVOTING_AUTH_NONE\n"
        )
        rows = (
            "0001\t1\tAPPLE INC\tCOM\t037833100\t\t1\t10\tSH\t\tSOLE\t\t0\t0\t10\n"
            "0001\t2\tAPPLE INC\tCOM\t037833100\t\t2\t20\tSH\t\tSOLE\t\t0\t0\t20\n"
            "0002\t3\tAPPLE INC\tCOM\t037833100\t\t3\t25\tSH\t\tSOLE\t\t0\t0\t25\n"
            "9999\t4\tOTHER CO\tCOM\t999999999\t\t999\t999\tSH\t\tSOLE\t\t0\t0\t999\n"
        )
        aggregates, learned = tb._aggregate_13f_stream(
            io.StringIO(header + rows), {"037833100": {"AAPL"}},
        )
        self.assertEqual(aggregates, {
            "AAPL": {"holder_count": 2, "total_shares": 55},
        })
        self.assertEqual(learned, {})
        self.assertNotIn("999999999", str(aggregates))

    def test_sec_discovery_failure_is_fail_soft(self):
        with patch.object(tb.requests, "get", side_effect=OSError("offline")):
            self.assertIsNone(tb._discover_latest_13f_zip_url())

    def test_resolved_zero_holders_is_available_not_unresolved(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            state_path = Path(tmp_dir) / "state.json"
            state_path.write_text(json.dumps({
                "checked_at": datetime.now(timezone.utc).isoformat(),
                "periods": [{
                    "period": "01jan2026-31mar2026",
                    "parsed_at": "2026-05-15T00:00:00+00:00",
                    "universe": ["ZERO"],
                    "aggregates": {"ZERO": {
                        "holder_count": 0,
                        "total_shares": 0,
                        "holder_count_delta": 0,
                        "share_count_delta_pct": 0.0,
                    }},
                }],
            }), encoding="utf-8")
            with patch.object(tb, "INSTITUTIONAL_13F_STATE_FILE", state_path), \
                    patch.object(tb, "_kickoff_institutional_refresh", return_value=False):
                payload = tb.get_ticker_institutional("zero")
        self.assertTrue(payload["available"])
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["holder_count"], 0)


class PublicPortfolioRegressionTests(unittest.TestCase):
    @staticmethod
    def _request():
        return Request({
            "type": "http",
            "method": "GET",
            "path": "/api/public/portfolio",
            "headers": [],
            "query_string": b"",
            "client": ("127.0.0.1", 12345),
            "server": ("test", 80),
            "scheme": "http",
        })

    def setUp(self):
        tb._public_rate.clear()

    def test_token_is_header_only(self):
        # Query token bol odstránený úplne — akceptuje sa iba Bearer/X-API-Token hlavička.
        self.assertEqual(tb._public_token_from_headers(None, None), "")
        self.assertEqual(tb._public_token_from_headers(None, "secret"), "secret")
        self.assertEqual(tb._public_token_from_headers("Bearer secret", "wrong"), "secret")
        import inspect
        params = inspect.signature(tb.get_public_portfolio).parameters
        self.assertNotIn("token", params)

    def test_public_portfolio_reuses_processed_snapshot(self):
        snapshot = {
            "positions": [{"symbol": "AAPL", "type": "Stock"}],
            "summary": {"equity": 1234.56, "orders_count": 2},
            "cached": True,
        }
        with (
            patch.object(tb, "PUBLIC_API_TOKEN", "secret"),
            patch.object(tb, "get_portfolio", return_value=snapshot) as get_portfolio,
        ):
            result = tb.get_public_portfolio(
                request=self._request(), account="1",
                authorization="Bearer secret", x_api_token=None,
            )
        get_portfolio.assert_called_once_with(account="1", refresh=0)
        self.assertEqual(result["positions"], snapshot["positions"])
        self.assertEqual(result["summary"], snapshot["summary"])
        self.assertEqual(result["source"], "cache")

    def test_missing_token_is_rejected(self):
        with patch.object(tb, "PUBLIC_API_TOKEN", "secret"):
            with self.assertRaises(HTTPException) as caught:
                tb.get_public_portfolio(
                    request=self._request(), account="1",
                    authorization=None, x_api_token=None,
                )
        self.assertEqual(caught.exception.status_code, 403)

    def test_invalid_account_is_rejected(self):
        with patch.object(tb, "PUBLIC_API_TOKEN", "secret"):
            with self.assertRaises(HTTPException) as caught:
                tb.get_public_portfolio(
                    request=self._request(), account="../evil",
                    authorization="Bearer secret", x_api_token=None,
                )
        self.assertEqual(caught.exception.status_code, 400)


class PublicRateLimitRegressionTests(unittest.TestCase):
    @staticmethod
    def _request(client_ip="127.0.0.1"):
        return Request({
            "type": "http",
            "method": "GET",
            "path": "/api/public/portfolio",
            "headers": [],
            "query_string": b"",
            "client": (client_ip, 12345),
            "server": ("test", 80),
            "scheme": "http",
        })

    def setUp(self):
        tb._public_rate.clear()

    def test_limit_is_enforced_per_client(self):
        req = self._request()
        with patch.object(tb, "PUBLIC_RATE_LIMIT_MAX", 3):
            for _ in range(3):
                tb._check_public_rate_limit(req)
            with self.assertRaises(HTTPException) as caught:
                tb._check_public_rate_limit(req)
        self.assertEqual(caught.exception.status_code, 429)

    def test_expired_keys_are_pruned_active_kept(self):
        now = tb._time_module.time()
        expired = now - tb.PUBLIC_RATE_LIMIT_WINDOW - 10
        tb._public_rate["stale-client"] = [expired]
        tb._public_rate["active-client"] = [now]
        tb._check_public_rate_limit(self._request())
        self.assertNotIn("stale-client", tb._public_rate)
        self.assertIn("active-client", tb._public_rate)
        self.assertIn("127.0.0.1", tb._public_rate)

    def test_key_cap_triggers_overflow_clear(self):
        now = tb._time_module.time()
        with patch.object(tb, "_PUBLIC_RATE_MAX_KEYS", 5):
            for i in range(5):
                tb._public_rate[f"client-{i}"] = [now]
            tb._check_public_rate_limit(self._request("new-client"))
        # Nový kľúč nad stropom vyčistí tabuľku a zaeviduje iba seba.
        self.assertEqual(set(tb._public_rate), {"new-client"})


class EntryZoneRegressionTests(unittest.TestCase):
    @staticmethod
    def frame(count=100, last=110.0):
        close = [100.0] * (count - 1) + [last]
        return pd.DataFrame({"Open": close, "High": [120.0] * count,
                             "Low": [80.0] * count, "Close": close,
                             "Volume": [1000.0] * count},
                            index=pd.date_range("2020-01-03", periods=count, freq="W-FRI"))

    def zone(self, frame):
        with patch.object(tb, "_scanner_download_cached", return_value=frame) as download:
            result = tb._scanner_entry_zone("TEST")
        download.assert_called_once_with("TEST", "5y", "1wk")
        return result

    def test_known_ema_distance_and_atr(self):
        for close in (110.0, 90.0):
            with self.subTest(close=close):
                zone = self.zone(self.frame(last=close))
                ema = 100 + (close - 100) * 2 / 21
                self.assertEqual(zone["ema20_dist_pct"], round((close - ema) / close * 100, 2))
                self.assertEqual(zone["atr_pct"], round(40 / close * 100, 2))
                self.assertEqual(zone["bars"], 100)

    def test_range_extremes(self):
        self.assertEqual(self.zone(self.frame(last=120))["pos_52w"], 1.0)
        self.assertEqual(self.zone(self.frame(last=80))["pos_52w"], 0.0)

    def test_short_missing_and_failed_history(self):
        for frame in (None, pd.DataFrame(), self.frame(19)):
            zone = self.zone(frame)
            self.assertEqual(zone["bars"], 0 if frame is None else len(frame))
            for field in ("ema20_dist_pct", "pos_52w", "atr_pct"):
                self.assertIsNone(zone[field])
        self.assertIsNone(self.zone(self.frame(52))["ema20_dist_pct"])
        with patch.object(tb, "_scanner_download_cached", side_effect=RuntimeError("unavailable")):
            self.assertEqual(tb._scanner_entry_zone("TEST")["bars"], 0)

    def test_nonfinite_features_are_null_independently(self):
        frame = tb.add_indicators(self.frame())
        frame.loc[frame.index[-1], ["ema20_dist", "pos_52w", "atr"]] = [float("nan"), float("inf"), float("nan")]
        with patch.object(tb, "add_indicators", return_value=frame):
            zone = self.zone(self.frame())
        self.assertEqual(zone, {"timeframe": "weekly", "bars": 100,
                               "ema20_dist_pct": None, "pos_52w": None, "atr_pct": None})
        json.dumps(zone, allow_nan=False)

    def test_scan_preserves_original_trend_and_health_windows(self):
        daily, weekly, long_weekly = self.frame(120), self.frame(52), self.frame(200, 80)
        expected_trend = tb._weekly_trend(tb.add_indicators(weekly))
        expected_health = {"daily": tb.chart_health(tb.add_indicators(daily), "daily"),
                           "weekly": tb.chart_health(tb.add_indicators(weekly), "weekly")}
        def download(ticker, period, interval):
            return {("6mo", "1d"): daily, ("1y", "1wk"): weekly,
                    ("5y", "1wk"): long_weekly, ("1y", "1d"): daily}[(period, interval)].copy()
        with patch.object(tb, "_scanner_download_cached", side_effect=download) as cached:
            row = tb._scan_buy_signal_for_ticker("TEST", 30)
        self.assertEqual(json.dumps(row["weekly_trend"], sort_keys=True), json.dumps(expected_trend, sort_keys=True))
        self.assertEqual(json.dumps(row["chart_health"], sort_keys=True), json.dumps(expected_health, sort_keys=True))
        self.assertEqual(row["entry_zone"], self.zone(long_weekly))
        self.assertEqual(cached.call_args_list, [unittest.mock.call("TEST", "6mo", "1d"),
                                               unittest.mock.call("TEST", "1y", "1wk"),
                                               unittest.mock.call("TEST", "5y", "1wk"),
                                               unittest.mock.call("TEST", "1y", "1d"),
                                               unittest.mock.call("QQQ", "1y", "1d")])

    def test_build_and_export_preserve_scanner_block_including_nulls(self):
        zone = self.zone(self.frame(52))
        rs = {"benchmark": "QQQ", "rs_3m_pp": -42.6, "rs_6m_pp": None,
              "ticker_perf_3m_pct": -38, "bars": 100}
        scanner = {"ticker": "TEST", "entry_zone": zone, "relative_strength": rs}
        lots = [{"symbol": "TEST", "type": "Stock", "amount": 100, "pnl": 0}]
        with (
            patch.object(tb, "get_portfolio", return_value={"positions": lots}),
            patch.object(tb, "load_scanner_cache", return_value={"results": [scanner]}),
            patch.object(tb, "_load_position_classes", return_value={}),
            patch.object(tb, "_dash_settings", return_value=tb.DASH_SETTINGS_DEFAULTS),
            patch.object(tb, "_assistant_solvency", return_value={}),
            patch.object(tb, "_ticker_sector_etf_cached_only", return_value=(None, None)),
            patch.object(tb, "_scanner_download_cached", side_effect=AssertionError("no recomputation")),
            patch.object(tb, "add_indicators", side_effect=AssertionError("no recomputation")),
        ):
            build = tb.get_build_candidates(account="1", refresh=0)["positions"][0]
            exported = tb._assistant_export_position("TEST", lots, scanner, {}, {},
                         tb.DASH_SETTINGS_DEFAULTS, 100, 100, build)
        self.assertIs(build["entry_zone"], zone)
        self.assertIs(exported["entry_zone"], zone)
        # V exporte zamerne LEN na urovni pozicie, nie aj v build bloku —
        # jeden payload nesmie niest to iste cislo dvakrat.
        self.assertNotIn("entry_zone", exported["build"])
        self.assertIs(build["relative_strength"], rs)
        self.assertIs(exported["relative_strength"], build["relative_strength"])
        self.assertNotIn("relative_strength", exported["build"])


class ScannerRelativeStrengthRegressionTests(unittest.TestCase):
    def test_math_matches_endpoint_formula_without_intermediate_rounding(self):
        ticker = pd.DataFrame({"Close": [83.7 + i * 0.43 for i in range(160)]})
        bench = pd.DataFrame({"Close": [201.3 + i * 0.81 for i in range(160)]})
        def perf(df, days):
            c = df["Close"].astype(float)
            return (c.iloc[-1] - c.iloc[-days - 1]) / c.iloc[-days - 1] * 100
        with patch.object(tb, "_scanner_download_cached", side_effect=[ticker, bench]) as cached:
            rs = tb._scanner_relative_strength("TEST")
        self.assertEqual(cached.call_args_list, [unittest.mock.call("TEST", "1y", "1d"),
                                               unittest.mock.call("QQQ", "1y", "1d")])
        self.assertEqual(rs, {"benchmark": "QQQ", "bars": 160,
            "rs_3m_pp": round(perf(ticker, 63) - perf(bench, 63), 2),
            "rs_6m_pp": round(perf(ticker, 126) - perf(bench, 126), 2),
            "ticker_perf_3m_pct": round(perf(ticker, 63), 2)})

    def test_history_boundaries_and_invalid_prices(self):
        for count in (0, 63, 64, 126, 127):
            frame = pd.DataFrame({"Close": [100.0] * count})
            with self.subTest(count=count), patch.object(tb, "_scanner_download_cached", return_value=frame):
                rs = tb._scanner_relative_strength("TEST")
                self.assertEqual(rs["bars"], count)
                self.assertEqual(rs["rs_3m_pp"], 0 if count >= 64 else None)
                self.assertEqual(rs["rs_6m_pp"], 0 if count >= 127 else None)
        for bad in (0, float("nan"), float("inf")):
            frame = pd.DataFrame({"Close": [100.0] * 127})
            frame.loc[63, "Close"] = bad
            with patch.object(tb, "_scanner_download_cached", return_value=frame):
                rs = tb._scanner_relative_strength("TEST")
            self.assertIsNone(rs["rs_3m_pp"])
            self.assertEqual(rs["rs_6m_pp"], 0)
            json.dumps(rs, allow_nan=False)

    def test_benchmark_failure_preserves_ticker_perf_and_early_scan_has_block(self):
        frame = pd.DataFrame({"Close": [100.0] * 127})
        with patch.object(tb, "_scanner_download_cached", side_effect=[frame, RuntimeError("offline")]):
            rs = tb._scanner_relative_strength("TEST")
        self.assertEqual(rs["ticker_perf_3m_pct"], 0)
        self.assertIsNone(rs["rs_3m_pp"])
        with patch.object(tb, "_scanner_download_cached", return_value=frame.iloc[:10]):
            row = tb._scan_buy_signal_for_ticker("TEST", 30)
        self.assertEqual(row["error"], "Nedostatok dat")
        self.assertEqual(row["relative_strength"]["bars"], 10)
        self.assertIsNone(row["relative_strength"]["rs_3m_pp"])


class BuildReadinessRegressionTests(unittest.TestCase):
    def build(self, classes=None, scanner=None, settings=None):
        positions = [{"symbol": sym, "type": "Stock", "amount": amount}
                     for sym, amount in (("A", 100), ("B", 200), ("C", 700))]
        if classes is None:
            classes = {s: {"position_class": "CORE", "target_weight": 50} for s in "ABC"}
        with (patch.object(tb, "get_portfolio", return_value={"positions": positions}),
              patch.object(tb, "_load_position_classes", return_value=classes),
              patch.object(tb, "_dash_settings", return_value={**tb.DASH_SETTINGS_DEFAULTS, **(settings or {})}),
              patch.object(tb, "load_scanner_cache", return_value={"results": scanner or []})):
            return tb.get_build_candidates(account="1", refresh=0)

    def test_missing_class_and_target_precede_bad_chart(self):
        for classes, settings, reason in [({}, {}, "trieda"),
                ({"A": {"position_class": "CORE"}}, {"class_ratio_core": 0}, "cieľová váha")]:
            with self.subTest(reason=reason):
                data = self.build(classes, [{"ticker": "A", "chart_health": {"daily": {"status": "Bad"}}}], settings)
                row = next(r for r in data["positions"] if r["symbol"] == "A")
                self.assertEqual(row["readiness"], "no_data")
                self.assertIn(reason, row["readiness_reason"])

    def test_weight_blocks_precede_missing_data(self):
        for extra, reason in [({"max_weight": 5}, "nad stropom"), ({"target_weight": 10}, "na cieli")]:
            with self.subTest(reason=reason):
                data = self.build({"A": {"position_class": "CORE", "target_weight": 50, **extra}})
                row = next(r for r in data["positions"] if r["symbol"] == "A")
                self.assertEqual((row["readiness"], row["readiness_reason"]), ("blocked", reason))

    def test_real_chart_health_output_blocks_build(self):
        # Porovnanie bolo == "Bad", ale chart_health() vracia status "bad"
        # (malé písmená; "Bad" je len label). Titul s pokazeným grafom teda
        # v produkcii NIKDY neblokoval a mohol byť PRIPRAVENÝ. Fixture "Bad"
        # prevzatý z dokumentácie to zakryl — preto sa status berie z reálnej funkcie.
        import numpy as np
        idx = pd.date_range("2025-01-01", periods=260, freq="B")
        close = np.concatenate([np.linspace(100, 150, 200), np.linspace(150, 80, 60)])
        df = pd.DataFrame({"Open": close * 1.01, "High": close * 1.02, "Low": close * 0.97, "Close": close,
                           "Volume": np.r_[np.full(250, 1e6), np.full(10, 4e6)]}, index=idx)
        health = tb.chart_health(tb.add_indicators(df), "daily")
        self.assertEqual(health["status"], "bad", "fixture už nevyrába zlý graf")
        data = self.build(scanner=[{"ticker": "A", "chart_health": {"daily": health},
                                    "entry_zone": {"ema20_dist_pct": 1, "atr_pct": 5}}])
        row = next(r for r in data["positions"] if r["symbol"] == "A")
        self.assertEqual(row["readiness"], "blocked")
        self.assertIn("denný", row["readiness_reason"])

    def test_bad_chart_either_timeframe_precedes_missing_zone(self):
        for frame, label in [("daily", "denný"), ("weekly", "týždenný")]:
            data = self.build(scanner=[{"ticker": "A", "chart_health": {frame: {"status": "Bad"}}}])
            row = next(r for r in data["positions"] if r["symbol"] == "A")
            self.assertEqual(row["readiness"], "blocked")
            self.assertIn(label, row["readiness_reason"])

    def test_rs_gate_exclusive_tunable_and_unknown_falls_through(self):
        for threshold in (-20, -25):
            for rs, expected in ((-42.6, "blocked"), (threshold - 0.01, "blocked"),
                                 (threshold, "ready"), (threshold + 0.01, "ready"), (None, "ready")):
                with self.subTest(threshold=threshold, rs=rs):
                    data = self.build(scanner=[{"ticker": "A", "relative_strength": {"rs_3m_pp": rs},
                        "entry_zone": {"ema20_dist_pct": 1, "atr_pct": 5}}],
                        settings={"build_rs_min_pp": threshold})
                    row = next(r for r in data["positions"] if r["symbol"] == "A")
                    self.assertEqual(row["readiness"], expected)
                    if rs == -42.6:
                        self.assertEqual(row["readiness_reason"], "zaostáva za QQQ o 42.6 pp za 3M")
        data = self.build(scanner=[{"ticker": "A", "relative_strength": {"rs_3m_pp": None},
                                   "entry_zone": {"ema20_dist_pct": 10, "atr_pct": 5}}])
        self.assertEqual(next(r for r in data["positions"] if r["symbol"] == "A")["readiness"], "wait")

    def test_rs_gate_after_health_before_missing_zone(self):
        scanner = {"ticker": "A", "relative_strength": {"rs_3m_pp": -42.6}}
        for health, reason in (({}, "zaostáva"), ({"daily": {"status": "Bad"}}, "zlý graf")):
            data = self.build(scanner=[{**scanner, "chart_health": health}])
            row = next(r for r in data["positions"] if r["symbol"] == "A")
            self.assertEqual(row["readiness"], "blocked")
            self.assertIn(reason, row["readiness_reason"])

    def test_missing_scanner_zone_distance_and_atr_fail_soft(self):
        for scanner in [[], [{"ticker": "A"}], [{"ticker": "A", "entry_zone": {"ema20_dist_pct": None}}],
                        [{"ticker": "A", "entry_zone": {"ema20_dist_pct": 1, "atr_pct": None}}]]:
            with self.subTest(scanner=scanner):
                data = self.build(scanner=scanner)
                row = next(r for r in data["positions"] if r["symbol"] == "A")
                self.assertEqual(row["readiness"], "no_data")
                self.assertIsNone(data["next_step"])

    def test_atr_gate_inclusive_tunable_and_risk_is_not_bad(self):
        for distance, expected in [(-3, "ready"), (10, "ready"), (10.01, "wait")]:
            data = self.build(scanner=[{"ticker": "A", "entry_zone": {"ema20_dist_pct": distance, "atr_pct": 5},
                                       "chart_health": {"daily": {"status": "Risk"}}}],
                              settings={"build_entry_atr_mult": 2})
            row = next(r for r in data["positions"] if r["symbol"] == "A")
            self.assertEqual(row["readiness"], expected)
            self.assertEqual(row["state"], "build")
            if expected == "wait":
                self.assertIsNone(data["next_step"])

    def test_next_step_largest_ready_gap_and_default_order(self):
        scanner = [{"ticker": s, "entry_zone": {"ema20_dist_pct": 2, "atr_pct": 5}} for s in "AB"]
        data = self.build(scanner=scanner)
        self.assertEqual([r["symbol"] for r in data["positions"]], ["A", "B", "C"])
        row = data["positions"][0]
        self.assertEqual(data["next_step"], {"symbol": "A", "amount": 100, "gap_amount": 400, "gap_pct": 40,
                         "readiness": "ready", "reason": row["readiness_reason"]})
        scanner[0]["entry_zone"]["ema20_dist_pct"] = 20
        data = self.build(scanner=scanner)
        self.assertEqual([r["readiness"] for r in data["positions"]], ["ready", "wait", "blocked"])
        self.assertEqual(data["next_step"]["symbol"], "B")


class BuildTrancheRegressionTests(unittest.TestCase):
    def build(self, gap=40, tranche=100):
        positions = [{"symbol": "A", "type": "Stock", "amount": 100},
                     {"symbol": "B", "type": "Stock", "amount": 900}]
        with (patch.object(tb, "get_portfolio", return_value={"positions": positions}),
              patch.object(tb, "_load_position_classes", return_value={
                  "A": {"position_class": "CORE", "target_weight": 10 + gap / 10}}),
              patch.object(tb, "_dash_settings", return_value={**tb.DASH_SETTINGS_DEFAULTS, "build_tranche_usd": tranche}),
              patch.object(tb, "load_scanner_cache", return_value={"results": [
                  {"ticker": "A", "entry_zone": {"ema20_dist_pct": 1, "atr_pct": 5}}]})):
            return tb.get_build_candidates(account="1", refresh=0)

    def test_small_gap_blocks_without_changing_weight_state(self):
        row = next(r for r in self.build()["positions"] if r["symbol"] == "A")
        self.assertEqual(row["state"], "build")
        self.assertEqual(row["readiness"], "blocked")
        self.assertEqual(row["readiness_reason"], "medzera $40 je menšia než jedna tranža $100")
        self.assertIsNone(row["suggested_amount"])

    def test_exact_tranche_is_ready_and_suggested(self):
        row = self.build(gap=100)["positions"][0]
        self.assertEqual(row["gap_amount"], 100)
        self.assertEqual(row["readiness"], "ready")
        self.assertEqual(row["suggested_amount"], 100)

    def test_tranche_is_tunable(self):
        self.assertEqual(self.build(gap=100, tranche=101)["positions"][0]["readiness"], "blocked")
        self.assertEqual(self.build(gap=100, tranche=50)["positions"][0]["suggested_amount"], 50)

    def test_next_step_names_one_tranche(self):
        self.assertEqual(self.build(gap=400, tranche=75)["next_step"]["amount"], 75)


class WeeklyBuildRegressionTests(unittest.TestCase):
    @staticmethod
    def ready(ticker, gap=10):
        return {"symbol": ticker, "readiness": "ready", "gap_pct": gap,
                "gap_amount": gap * 100, "suggested_amount": 100}

    def plan(self, rows=None, items=None, error=None):
        with (patch.object(tb, "_investor_cache_get", return_value=None),
              patch.object(tb, "_investor_cache_set", side_effect=lambda key, data: data),
              patch.object(tb, "get_investor_inbox", return_value={"items": items or []}),
              patch.object(tb, "_get_portfolio_holdings", return_value={"HELD": {}}),
              patch.object(tb, "get_build_candidates", return_value={"positions": rows or []}, side_effect=error) as build,
              patch.object(tb, "_dash_settings", return_value=tb.DASH_SETTINGS_DEFAULTS),
              patch.object(tb, "load_scanner_cache", return_value={"results": [{"ticker": t, "dip_total": 95} for t in ["B", "NEW"]]}),
              patch.object(tb, "enrich_scanner_payload", side_effect=lambda data: data),
              patch.object(tb, "_passes_weekly_buy_rule", return_value=True)):
            result = tb.get_investor_plan(refresh=1)
        return result, build

    def test_earnings_risk_wins_over_build_and_barrier_follows(self):
        # Titul s earnings o dva dni nesmie dostať "tranža $100" a zároveň
        # prísť o varovanie ako o duplicitu. Bariéra ukazuje ďalší BUILD titul.
        # Tri silnejšie položky obsadia "Pozri dnes" (top-3, skóre 9); SOON má
        # skóre 3 < polovica, takže o ňom rozhoduje až deduplikácia riziko vs. BUILD.
        # Bez nich by SOON skončil v Pozri dnes a test by nič neoveroval.
        filler = [{"ticker": f"F{i}", "kinds": ["profit"], "severity": "mixed",
                   "reasons": [{"kind": "profit"}] * 3} for i in range(3)]
        items = filler + [{"ticker": "SOON", "kinds": ["earnings"], "severity": "watch", "reasons": [
            {"kind": "earnings", "summary": "SOON hlási výsledky o 2 dni."}]}]
        result, _ = self.plan([self.ready("SOON", 12), self.ready("LATER", 8)], items)
        self.assertNotIn("SOON", [r["ticker"] for r in result["focus"]], "fixture: SOON nesmie byť v Pozri dnes")
        self.assertEqual([r["ticker"] for r in result["risks"]], ["SOON"])
        self.assertEqual([r["ticker"] for r in result["build"]], ["LATER"])
        self.assertEqual(result["build_first"]["ticker"], "LATER")

    def test_build_account_one_order_limit_and_summary(self):
        plan, build = self.plan([self.ready(t, 10-i) for i, t in enumerate("BCDE")])
        build.assert_called_once_with(account="1", refresh=0)
        self.assertEqual([r["ticker"] for r in plan["build"]], list("BCD"))
        self.assertIn("tranža $100", plan["build"][0]["summary"])
        self.assertEqual(plan["build_first"], {"ticker": "B", "amount": 100})

    def test_dca_wins_build_and_build_wins_buy(self):
        # Seven urgent rows occupy focus; the weaker DCA row reaches its own section.
        items = [{"ticker": f"F{i}", "reasons": [{}, {}, {}], "severity": "mixed"} for i in range(7)]
        items.append({"ticker": "DCA", "kinds": ["dca"], "reasons": [{}]})
        plan, _ = self.plan([self.ready("DCA"), self.ready("B")], items)
        self.assertEqual([r["ticker"] for r in plan["dca"]], ["DCA"])
        self.assertEqual([r["ticker"] for r in plan["build"]], ["B"])
        self.assertEqual([r["ticker"] for r in plan["buy_candidates"]], ["NEW"])

    def test_no_ready_means_no_barrier(self):
        plan, _ = self.plan([{**self.ready("B"), "readiness": "wait"}])
        self.assertIsNone(plan["build_first"])
        self.assertEqual(plan["build"], [])
        self.assertEqual(len(plan["buy_candidates"]), 2)

    def test_build_failure_keeps_other_sections(self):
        plan, build = self.plan(error=RuntimeError("portfolio unavailable"))
        build.assert_called_once_with(account="1", refresh=0)
        self.assertEqual(plan["build"], [])
        self.assertIsNone(plan["build_first"])
        self.assertEqual(len(plan["buy_candidates"]), 2)
        self.assertEqual(plan["quiet"]["tickers"], ["HELD"])


class PortfolioBuildRegressionTests(unittest.TestCase):
    """Fáza 1 modulu BUILD: gap = cieľ − váha, žiadne skóre."""

    PORTFOLIO = {
        "summary": {"equity": 30000},
        "positions": [
            {"symbol": "AAPL", "name": "Apple", "type": "Stock", "amount": 1000, "pnl": 100},
            {"symbol": "AAPL", "name": "Apple", "type": "Stock", "amount": 1000, "pnl": -50},
            {"symbol": "VWCE", "name": "ETF", "type": "ETF", "amount": 2000, "pnl": 0},
            {"symbol": "BTC", "name": "Bitcoin", "type": "Crypto", "amount": 6000, "pnl": 500},
        ],
    }

    def _build(self, classes):
        with (
            patch.object(tb, "get_portfolio", return_value=self.PORTFOLIO),
            patch.object(tb, "_load_position_classes", return_value=classes),
        ):
            return tb.get_build_candidates(account="1")

    def test_weight_uses_stock_etf_book_not_account_equity(self):
        data = self._build({"AAPL": {"position_class": "CORE", "target_weight": 60}})
        rows = {r["symbol"]: r for r in data["positions"]}
        # Kniha je 2000 + 2000 = 4000, nie equity 30000, a krypto v nej nie je.
        self.assertEqual(data["book_value"], 4000)
        self.assertNotIn("BTC", rows)
        self.assertEqual(rows["AAPL"]["weight_pct"], 50.0)   # 2000/4000, nie 2000/30000
        self.assertEqual(rows["AAPL"]["gap_pct"], 10.0)
        self.assertEqual(rows["AAPL"]["gap_amount"], 400.0)
        self.assertEqual(rows["AAPL"]["state"], "build")

    def test_position_over_max_weight_is_not_a_build_candidate(self):
        data = self._build({"AAPL": {"position_class": "CORE", "target_weight": 60, "max_weight": 40}})
        rows = {r["symbol"]: r for r in data["positions"]}
        # Strop prebíja cieľ — inak by karta odporúčala dokupovať cez vlastný limit.
        self.assertEqual(rows["AAPL"]["state"], "over_max")
        self.assertEqual(rows["VWCE"]["state"], "unclassified")
        self.assertEqual(data["counts"]["unclassified"], 1)

    def test_targets_are_derived_from_class_ratio_and_sum_to_100(self):
        data = self._build({
            "AAPL": {"position_class": "CORE"},
            "VWCE": {"position_class": "SPECULATIVE"},
        })
        rows = {r["symbol"]: r for r in data["positions"]}
        # Pomer 4:1 → 80/20, normalizované na 100 % cez zaradené pozície.
        self.assertEqual(rows["AAPL"]["target_weight"], 80.0)
        self.assertEqual(rows["VWCE"]["target_weight"], 20.0)
        self.assertEqual(rows["AAPL"]["target_source"], "class")
        self.assertEqual(data["target_weight_sum"], 100.0)

    def test_manual_target_beats_derived_one(self):
        data = self._build({
            "AAPL": {"position_class": "CORE", "target_weight": 12},
            "VWCE": {"position_class": "CORE"},
        })
        rows = {r["symbol"]: r for r in data["positions"]}
        # Ručné číslo sa nesmie prepísať odvodením, inak sa názor stratí.
        self.assertEqual(rows["AAPL"]["target_weight"], 12)
        self.assertEqual(rows["AAPL"]["target_source"], "manual")
        self.assertEqual(rows["VWCE"]["target_weight"], 50.0)
        self.assertEqual(data["manual_targets"], 1)

    def test_shared_helper_matches_build_endpoint_for_same_positions(self):
        classes = {"AAPL": {"position_class": "CORE", "target_weight": 60}}
        with (
            patch.object(tb, "get_portfolio", return_value=self.PORTFOLIO),
            patch.object(tb, "_load_position_classes", return_value=classes),
        ):
            endpoint_rows = {row["symbol"]: row for row in tb.get_build_candidates(account="1")["positions"]}
            helper_rows = {row["symbol"]: row for row in tb._build_position_rows(self.PORTFOLIO["positions"])[0]}
        for symbol in endpoint_rows:
            for key in ("position_class", "target_weight", "target_source", "gap_pct", "state"):
                self.assertEqual(helper_rows[symbol][key], endpoint_rows[symbol][key])

    def test_zero_ratio_class_gets_zero_target_not_a_crash(self):
        with patch.object(tb, "_dash_settings", return_value={
            **tb.DASH_SETTINGS_DEFAULTS, "class_ratio_speculative": 0}):
            data = self._build({
                "AAPL": {"position_class": "CORE"},
                "VWCE": {"position_class": "SPECULATIVE"},
            })
        rows = {r["symbol"]: r for r in data["positions"]}
        self.assertEqual(rows["AAPL"]["target_weight"], 100.0)
        self.assertEqual(rows["VWCE"]["target_weight"], 0.0)
        self.assertEqual(rows["VWCE"]["state"], "at_target")

    def test_seed_fills_evenly_and_never_overwrites_manual_work(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "position_classes.json"
            with (
                patch.object(tb, "POSITION_CLASSES_FILE", path),
                patch.object(tb, "get_portfolio", return_value=self.PORTFOLIO),
            ):
                asyncio.run(tb.save_position_classes(_JsonRequest(
                    {"classes": {"AAPL": {"position_class": "SPECULATIVE", "target_weight": 12}}})))
                out = tb.seed_position_classes(account="1")
                stored = tb._load_position_classes()
                # Dva Stock/ETF tickery (krypto sa neráta), jeden už zaradený.
                self.assertEqual(out["positions"], 2)
                self.assertEqual((out["seeded"], out["kept"]), (1, 1))
                # Seed NEUKLADÁ cieľ — ten sa odvodzuje z triedy.
                self.assertNotIn("target_weight", stored["VWCE"])
                # Ručné rozhodnutie musí prežiť; seed dopĺňa, neprepisuje.
                self.assertEqual(stored["AAPL"]["position_class"], "SPECULATIVE")
                self.assertEqual(stored["AAPL"]["target_weight"], 12)
                self.assertEqual(stored["VWCE"]["position_class"], "CORE")
                self.assertEqual(stored["VWCE"]["note"], "seed")
                tb.seed_position_classes(account="1", overwrite=1)
                reseeded = tb._load_position_classes()["AAPL"]
                self.assertEqual(reseeded["position_class"], "CORE")
                self.assertNotIn("target_weight", reseeded)

    def test_seed_flag_clears_once_the_value_is_edited(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "position_classes.json"
            with (
                patch.object(tb, "POSITION_CLASSES_FILE", path),
                patch.object(tb, "get_portfolio", return_value=self.PORTFOLIO),
            ):
                tb.seed_position_classes(account="1")
                self.assertTrue({r["symbol"]: r for r in tb.get_build_candidates(account="1")["positions"]}["AAPL"]["is_seed"])
                asyncio.run(tb.save_position_classes(_JsonRequest(
                    {"classes": {"AAPL": {"position_class": "CORE", "target_weight": 8}}})))
                rows = {r["symbol"]: r for r in tb.get_build_candidates(account="1")["positions"]}
                # Ručná úprava zahodí značku seed — inak by "čo ešte prejsť" nikdy neubúdalo.
                self.assertFalse(rows["AAPL"]["is_seed"])

    def test_classes_round_trip_and_reject_unknown_class(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "position_classes.json"
            with patch.object(tb, "POSITION_CLASSES_FILE", path):
                asyncio.run(tb.save_position_classes(_JsonRequest(
                    {"classes": {"aapl": {"position_class": "core", "target_weight": 5}}})))
                stored = tb._load_position_classes()
                self.assertEqual(stored["AAPL"]["position_class"], "CORE")
                self.assertIn("updated_at", stored["AAPL"])
                with self.assertRaises(tb.HTTPException):
                    asyncio.run(tb.save_position_classes(_JsonRequest(
                        {"classes": {"MSFT": {"position_class": "GROWTH"}}})))
                # Zmazanie musí ísť z UI, inak sa preklep opravuje ručne v súbore.
                asyncio.run(tb.save_position_classes(_JsonRequest({"classes": {"AAPL": None}})))
                self.assertEqual(tb._load_position_classes(), {})


class TickerTagsRegressionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "ticker_tags.json"
        self.mock_path = patch.object(tb, "TICKER_TAGS_FILE", self.path)
        self.mock_path.start()
        self.addCleanup(self.mock_path.stop)

    def save(self, body):
        return asyncio.run(tb.save_ticker_tags(_JsonRequest(body)))

    def seed(self):
        result = self.save({"tags": [{"label": " Nešahať ", "color": "#85F"},
                                     {"label": "Pozri", "color": "#d99a28"}]})
        a, b = [tag["id"] for tag in result["tags"]]
        self.save({"assignments": {"aapl": a, "MSFT": a, "AMD": b}})
        return a, b

    def test_invalid_color_rejected_without_writing(self):
        for color in ["red", "#12345", "#fff;display:none", None]:
            with self.assertRaises(HTTPException) as caught:
                self.save({"tags": [{"label": "Test", "color": color}]})
            self.assertEqual(caught.exception.status_code, 400)
            self.assertIn(repr(color), caught.exception.detail)
        self.assertFalse(self.path.exists())

    def test_deletion_clears_every_reference_in_same_write(self):
        a, b = self.seed()
        remaining = [tag for tag in tb.get_ticker_tags()["tags"] if tag["id"] == b]
        self.save({"tags": remaining})
        stored = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(stored["assignments"], {"AMD": b})
        self.assertEqual(tb.get_ticker_tags(), stored)

    def test_null_assignment_is_partial(self):
        a, b = self.seed()
        self.save({"assignments": {"aapl": None}})
        self.assertEqual(tb.get_ticker_tags()["assignments"], {"MSFT": a, "AMD": b})

    def test_get_drops_dangling_and_invalid_disk_records(self):
        a, b = self.seed()
        stored = json.loads(self.path.read_text(encoding="utf-8"))
        stored["assignments"]["BAD"] = "does-not-exist"
        stored["assignments"]["LIST"] = []
        stored["tags"].append({"id": "unsafe", "label": "Bad", "color": "red;"})
        stored["assignments"]["UNSAFE"] = "unsafe"
        self.path.write_text(json.dumps(stored), encoding="utf-8")
        self.assertEqual(tb.get_ticker_tags()["assignments"], {"AAPL": a, "MSFT": a, "AMD": b})

    def test_rename_reorder_preserves_server_ids_and_assignments(self):
        a, b = self.seed()
        tags = tb.get_ticker_tags()["tags"][::-1]
        tags[1]["label"] = "Premenované"
        self.save({"tags": tags})
        result = tb.get_ticker_tags()
        self.assertEqual([tag["id"] for tag in result["tags"]], [b, a])
        self.assertEqual(result["assignments"]["AAPL"], a)
        self.assertEqual(result["tags"][1]["color"], "#85f")

    def test_invalid_label_id_count_and_assignment_are_atomic(self):
        self.seed()
        before = self.path.read_bytes()
        for body in [
            {"tags": [{"label": "  ", "color": "#fff"}]},
            {"tags": [{"label": "x" * 25, "color": "#fff"}]},
            {"tags": [{"label": "x", "color": "#fff", "id": "client-id"}]},
            {"tags": [{"label": "x", "color": "#fff"}] * 13},
            {"tags": [], "assignments": {"AAPL": "missing"}},
        ]:
            with self.assertRaises(HTTPException):
                self.save(body)
            self.assertEqual(self.path.read_bytes(), before)

    def test_missing_corrupt_and_empty_file_are_tolerated(self):
        self.assertEqual(len(tb.get_ticker_tags()["tags"]), 2)
        self.path.write_text("broken", encoding="utf-8")
        self.assertEqual(tb.get_ticker_tags()["assignments"], {})
        self.save({"tags": []})
        self.assertEqual(tb.get_ticker_tags(), {"tags": [], "assignments": {}})


class _JsonRequest:
    def __init__(self, payload):
        self._payload = payload

    async def json(self):
        return self._payload


class WeeklyEma200EventRegressionTests(unittest.TestCase):
    def _frame(self, closes, lows=None, highs=None, emas=None):
        import pandas as pd
        idx = pd.to_datetime(["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19"])
        lows = lows or closes
        highs = highs or closes
        return pd.DataFrame({"Close": closes, "Low": lows, "High": highs,
                             "ema200": emas or [100.0] * 4}, index=idx)

    SAT = datetime(2026, 10, 24, 12, tzinfo=timezone.utc)   # week of 10-19 closed
    WED = datetime(2026, 10, 21, 12, tzinfo=timezone.utc)   # week of 10-19 still open

    def test_cross_up_and_down_on_closed_week(self):
        self.assertEqual(tb._weekly_ema200_event(self._frame([95, 96, 98, 103]), self.SAT)["kind"], "cross_up")
        self.assertEqual(tb._weekly_ema200_event(self._frame([105, 104, 102, 97]), self.SAT)["kind"], "cross_down")

    def test_bounce_and_reject(self):
        f = self._frame([105, 104, 103, 104], lows=[104, 103, 102, 99])
        self.assertEqual(tb._weekly_ema200_event(f, self.SAT)["kind"], "bounce_up")
        f = self._frame([95, 96, 97, 96], highs=[96, 97, 98, 101])
        self.assertEqual(tb._weekly_ema200_event(f, self.SAT)["kind"], "reject_down")
        self.assertIsNone(tb._weekly_ema200_event(self._frame([110, 111, 112, 113]), self.SAT))

    def test_open_week_is_not_judged(self):
        # Mid-week the partial 10-19 bar crossing up must be ignored; 10-12 vs 10-05 decides.
        self.assertIsNone(tb._weekly_ema200_event(self._frame([95, 96, 98, 103]), self.WED))
        ev = tb._weekly_ema200_event(self._frame([95, 96, 103, 90]), self.WED)
        self.assertEqual((ev["kind"], ev["week"]), ("cross_up", "2026-10-12"))

    # Cases below were contributed by a Giotto trial run (2026-10-28) and checked locally.
    def test_friday_2100_utc_already_closed(self):
        exact = datetime(2026, 10, 23, 21, tzinfo=timezone.utc)
        ev = tb._weekly_ema200_event(self._frame([95, 96, 98, 103]), exact)
        self.assertEqual((ev["kind"], ev["week"]), ("cross_up", "2026-10-19"))
        self.assertEqual(ev["dist_pct"], 3.0)

    def test_no_event_below_without_touch(self):
        f = self._frame([95, 96, 97, 96], highs=[96, 97, 98, 99])
        self.assertIsNone(tb._weekly_ema200_event(f, self.SAT))

    def test_guards_short_frame_and_missing_ema200(self):
        self.assertIsNone(tb._weekly_ema200_event(self._frame([95, 96, 98, 103]).iloc[-2:], self.SAT))
        self.assertIsNone(tb._weekly_ema200_event(self._frame([95, 96, 98, 103]).drop(columns=["ema200"]), self.SAT))


class EarningsCacheOnlyRegressionTests(unittest.TestCase):
    """2026-10-26: expired 7-day caches over a weekend sent the whole portfolio to
    'Podklady nedostupné' in Prehľad Dnes."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def _call(self, finviz_quote=None):
        with patch.object(tb, "EARNINGS_SYMBOL_DIR", self.dir), \
             patch.object(tb, "_finviz_upcoming_earnings", return_value=None), \
             patch.object(tb, "_finviz_elite_quote", return_value=finviz_quote), \
             patch.object(tb, "_earnings_next_date_uncached", side_effect=AssertionError("network")):
            return tb._earnings_next_date("ADBE", refresh=0, cache_only=True)

    def test_expired_cache_still_answers(self):
        (self.dir / "ADBE.json").write_text(json.dumps({"schema_version": tb.EARNINGS_SYMBOL_SCHEMA_VERSION,
            "fetched_at": "2026-10-01T00:00:00+00:00", "date": "2026-12-10"}), encoding="utf-8")
        self.assertEqual(self._call(), "2026-12-10")

    def test_fresh_finviz_without_upcoming_means_none(self):
        self.assertIsNone(self._call({"earnings_date_iso": "2026-09-10"}))

    def test_nothing_known_still_raises(self):
        with self.assertRaises(LookupError):
            self._call()


class HomeTodayRegressionTests(unittest.TestCase):
    def setUp(self):
        from datetime import timedelta
        history = tempfile.TemporaryDirectory()
        self.addCleanup(history.cleanup)
        self.now = datetime.now(timezone.utc)
        self.tomorrow = (self.now + timedelta(days=1)).date().isoformat()
        self.old = (self.now - timedelta(days=366)).isoformat()
        self.young = (self.now - timedelta(days=364)).isoformat()
        self.snapshot = {"ts": self.now.timestamp(), "summary": {"cash": 250, "equity": 9000, "daily_pnl": 12},
                         "orders": [{"symbol": "E", "type": "Stock", "amount": 50, "isBuy": True}],
                         "data": [self.lot(t) for t in ("E", "D", "B", "C", "W", "H")]}
        self.rows = [{"symbol": t, "readiness": "ready", "readiness_reason": "existing reason", "gap_pct": 10}
                     for t in ("B", "E", "D")]
        self.rows += [{"symbol": "W", "readiness": "wait", "readiness_reason": "wait for EMA20"}]
        self.real_earnings = tb._earnings_next_date
        for name, kwargs in {
            "_HOME_TODAY_CACHE": {"new": {}},
            "_home_decision_archive_hashes": {"new": {}},
            "HOME_DECISION_HISTORY_DIR": {"new": Path(history.name)},
            "_assistant_snapshot": {"side_effect": lambda account: self.snapshot},
            "_dash_settings": {"return_value": dict(tb.DASH_SETTINGS_DEFAULTS)},
            "load_scanner_cache": {"return_value": {"results": [{"ticker": "C", "chart_health": {"daily": {"status": "Bad"}}}]}},
            "load_dip_scores": {"return_value": {t: {"total": 200} for t in ("E", "D", "C")}},
            "_build_position_rows": {"side_effect": lambda *args: (self.rows, 6000, {})},
            "_earnings_next_date": {"side_effect": lambda sym, **kw: self.tomorrow if sym == "E" else None},
            "get_portfolio": {"side_effect": AssertionError("must never fetch portfolio")},
        }.items():
            p = patch.object(tb, name, **kwargs); p.start(); self.addCleanup(p.stop)
        # Fix the tranche while preserving all actual trigger defaults.
        tb._dash_settings.return_value["build_tranche_usd"] = 100

    def lot(self, ticker, **fields):
        return {"symbol": ticker, "type": "Stock", "amount": 1000, "pnl": -250 if ticker in ("E", "D", "C", "H") else 50,
                "pnlPct": -80 if ticker in ("E", "D", "C") else 5, "openDateTime": self.old, **fields}

    def payload(self, refresh=1):
        return tb.get_home_today(account="1", refresh=refresh)

    def test_archives_served_decisions_once_per_cached_result(self):
        first = self.payload()
        self.payload(refresh=0)
        paths = list(tb.HOME_DECISION_HISTORY_DIR.glob("*/*.json"))
        self.assertEqual(len(paths), 1)
        archived = json.loads(paths[0].read_text(encoding="utf-8"))
        self.assertEqual(archived["sections"], first["sections"])
        self.assertEqual(archived["portfolio_at"], first["snapshot_at"])
        self.assertGreaterEqual(archived["captured_at"], first["generated_at"])

    def test_fresh_home_requests_archive_only_changed_content(self):
        self.payload()
        self.payload()
        first, = tb.HOME_DECISION_HISTORY_DIR.glob("*/*.json")
        self.snapshot["ts"] += 1
        self.payload()
        self.payload()
        self.assertEqual(len(list(tb.HOME_DECISION_HISTORY_DIR.glob("*/*.json"))), 2)
        self.assertTrue(first.is_file())

    def test_prior_home_decision_memoizes_days_without_changing_selection(self):
        opened = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)
        before = opened - timedelta(hours=1)
        for captured, portfolio_at, kind in (
            (opened + timedelta(hours=1), opened, "future"),
            (opened, before, "at-fill"),
            (opened - timedelta(minutes=10), opened - timedelta(days=2, minutes=1), "stale"),
            (before, before, "dca"),
            (opened - timedelta(days=1), opened - timedelta(days=1), "build"),
        ):
            day_dir = tb.HOME_DECISION_HISTORY_DIR / captured.date().isoformat()
            tb._atomic_write_json(day_dir / captured.strftime("%H%M%S-%f.json"), {
                "captured_at": captured.isoformat(), "portfolio_at": portfolio_at.isoformat(),
                "sections": {"actions": [{"ticker": "AAA", "kind": kind}]},
            })
        cases = [(opened, "AAA"), (opened, "MISSING"), (before, "AAA"), (opened - timedelta(days=2), "AAA")]
        expected = [tb._prior_home_decision(stamp, ticker) for stamp, ticker in cases]
        self.assertEqual(expected[0]["kind"], "dca")
        self.assertEqual(expected[1], {"section": "absent", "captured_at": before.isoformat()})
        self.assertEqual(expected[2]["kind"], "build")
        self.assertIsNone(expected[3])
        days = {}
        with patch.object(tb, "_read_home_decision_day", wraps=tb._read_home_decision_day) as read:
            actual = [tb._prior_home_decision(stamp, ticker, days) for stamp, ticker in cases]
        self.assertEqual(actual, expected)
        self.assertEqual(read.call_count, len(days))

    def test_home_activity_keeps_individual_ratings_and_only_reported_earnings(self):
        today = self.now.date().isoformat()
        yesterday = (self.now.date() - timedelta(days=1)).isoformat()
        record = {"events": [
            {"date": today, "type": "R", "ratings": [
                {"analyst": "First", "action": "Upgrade", "rating": "Buy"},
                {"analyst": "Second", "action": "Initiated", "rating": "Hold"},
            ]},
            {"date": yesterday, "type": "E", "upcoming": True},
            {"date": today, "type": "E", "upcoming": False},
            {"date": today, "type": "E", "eps_actual": 0},
            {"date": self.tomorrow, "type": "R", "analyst": "Future"},
        ]}
        with patch.object(tb, "_chart_events_record", side_effect=lambda sym: record if sym == "D" else None):
            payload = self.payload()
        self.assertEqual(payload["activity_covered"], ["D"])
        self.assertEqual([row["kind"] for row in payload["activity"]], ["rating", "rating", "earnings"])
        self.assertEqual(len({row["id"] for row in payload["activity"]}), 3)
        self.assertEqual(payload["activity"][-1]["date"], today)

    def test_portfolio_sparklines_use_only_cached_daily_closes_in_window(self):
        def day(days_ago):
            return (self.now.date() - timedelta(days=days_ago)).isoformat()

        def candles_for(path):
            if path.name != "D_OneDay":
                return None
            return {"candles": [{"candles": [
                {"fromDate": day(0), "close": 8},
                {"fromDate": day(30), "close": 1},
                {"fromDate": day(29), "close": 4},
                {"fromDate": day(2), "close": 0},
            ]}]}

        index = pd.to_datetime([day(7), day(1)])
        fallback = pd.DataFrame({"Close": [9, 10]}, index=index)
        with patch.object(tb, "cache_read", side_effect=candles_for), \
             patch.object(tb, "_read_scanner_daily_cache", side_effect=lambda sym: fallback if sym == "B" else None), \
             patch.object(tb, "get_ohlcv", side_effect=AssertionError("must not request candles")):
            result = tb.get_portfolio_sparklines("D,B,D,UNKNOWN")["items"]
        self.assertEqual(result, {
            "D": {"from": day(29), "to": day(0), "closes": [4, 8]},
            "B": {"from": day(7), "to": day(1), "closes": [9, 10]},
        })
        with self.assertRaises(HTTPException):
            tb.get_portfolio_sparklines("../file")

    def test_recent_purchases_use_pretrade_state_and_include_closed_lots(self):
        bought = self.now - timedelta(hours=3)
        before = bought - timedelta(hours=1)
        after = bought + timedelta(hours=1)
        for captured, kind in ((before, "dca"), (after, "build")):
            path = tb.HOME_DECISION_HISTORY_DIR / captured.date().isoformat() / captured.strftime("%H%M%S-%f.json")
            tb._atomic_write_json(path, {
                "captured_at": captured.isoformat(), "portfolio_at": captured.isoformat(),
                "sections": {"actions": [{"ticker": "D", "kind": kind, "amount": 100}]},
            })

        def open_lot(ticker, pos, stamp, amount):
            return dict(symbol=ticker, positionId=pos, type="Stock", isBuy=True,
                        openDateTime=stamp.isoformat(), amount=amount)

        def closed_lot(ticker, pos, stamp, amount, closed):
            return dict(symbol=ticker, positionId=pos, type="Stock", isBuy=True,
                        openTimestamp=stamp.isoformat(), closeTimestamp=closed.isoformat(),
                        investment=amount)

        portfolio = {"positions": [
            open_lot("D", "old", bought - timedelta(days=50), 120),
            open_lot("D", "partial", bought, 60),
        ]}
        history = {"trades": [
            closed_lot("D", "partial", bought, 40, after),
            closed_lot("NEW", "closed", bought, 90, after),
        ]}
        with patch.object(tb, "get_portfolio", return_value=portfolio), \
             patch.object(tb, "get_trade_history", return_value=history):
            result = tb.get_home_recent_purchases()
        rows = {row["ticker"]: row for row in result["purchases"]}
        self.assertEqual(len(result["purchases"]), 2)
        self.assertEqual(rows["D"]["kind"], "dca")
        self.assertEqual(rows["D"]["amount"], 100)
        self.assertEqual(rows["D"]["decision"]["captured_at"], before.isoformat())
        self.assertEqual(rows["NEW"]["kind"], "new")
        self.assertEqual(rows["NEW"]["amount"], 90)

        cutoff = self.now - timedelta(days=30)
        rows, incomplete = tb._recent_purchase_rows([], history["trades"], cutoff, self.now, False)
        self.assertTrue(incomplete)
        self.assertTrue(all(row["kind"] == "unknown" for row in rows))

    def test_single_membership_and_precedence(self):
        result = self.payload()
        self.assertEqual(result["membership"], {"E": "earnings", "D": "actions", "B": "actions", "C": "waiting", "W": "waiting", "H": "hold"})
        rows = [r["ticker"] for section in result["sections"].values() for r in section]
        self.assertEqual(sorted(rows), sorted(result["membership"]))
        self.assertEqual(len(rows), len(set(rows)))
        self.assertEqual([(r["ticker"], r["kind"]) for r in result["sections"]["actions"]], [("D", "dca"), ("B", "build")])
        self.assertTrue(result["sections"]["hold"][0]["loss_without_dca"])
        self.assertIn("daily", tb._dca_trigger_state([self.lot("C")], 200, {"daily_state": "Bad"}, tb._dash_settings())["blocking_conditions"][0])

    def test_cash_cap_after_orders_keeps_overflow(self):
        self.snapshot["summary"]["cash"] = 150
        result = self.payload()
        self.assertEqual(result["summary"]["cash_free_after_orders"], 100)
        self.assertEqual([r["ticker"] for r in result["sections"]["actions"]], ["D"])
        self.assertEqual(result["cash_deferred"], ["B"])
        row = next(r for r in result["sections"]["waiting"] if r["ticker"] == "B")
        self.assertTrue(row["cash_deferred"])
        self.assertEqual(row["amount"], 100)
        self.assertEqual(result["membership"]["B"], "waiting")

    def test_pending_order_flag_and_date(self):
        row = self.payload()["sections"]["earnings"][0]
        self.assertEqual(row, {"ticker": "E", "date": self.tomorrow, "pending_order": True})

    def test_earnings_window_uses_settings_and_includes_boundary(self):
        from datetime import timedelta
        tb._dash_settings.return_value["earnings_warn_days"] = 3
        boundary = (self.now + timedelta(days=3)).date().isoformat()
        outside = (self.now + timedelta(days=4)).date().isoformat()
        tb._earnings_next_date.side_effect = lambda sym, **kw: boundary if sym == "D" else outside
        result = self.payload()
        self.assertEqual([r["ticker"] for r in result["sections"]["earnings"]], ["D"])
        self.assertEqual(result["membership"]["E"], "actions")

    def test_build_order_etf_and_duplicate_lots(self):
        self.snapshot["summary"]["cash"] = 1000
        self.snapshot["data"] += [self.lot("B", type="ETF"), self.lot("CRYPTO", type="Crypto")]
        self.rows.insert(0, {"symbol": "H", "readiness": "ready", "readiness_reason": "largest gap"})
        result = self.payload()
        self.assertEqual([r["ticker"] for r in result["sections"]["actions"]], ["D", "H", "B"])
        self.assertEqual(len(result["membership"]), 6)
        self.assertNotIn("CRYPTO", result["membership"])

    def test_year_test_requires_all_open_lots(self):
        self.snapshot["data"] = [self.lot("OLD", pnl=10), self.lot("OLD", pnl=5),
                                 self.lot("MIX", pnl=10), self.lot("MIX", openDateTime=self.young),
                                 self.lot("LOSS", pnl=-10), self.lot("UNKNOWN", openDateTime=None)]
        result = self.payload()["year_test"]
        self.assertEqual(result["lots_total"], 6)
        self.assertEqual(result["lots_passed"], 4)
        self.assertEqual(result["unknown_dates"], 1)
        self.assertEqual(result["candidates"], [{"ticker": "LOSS", "in_profit": False}, {"ticker": "OLD", "in_profit": True}])

    def test_account_policy_and_failure_are_http_safe(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        app = FastAPI()
        app.get("/api/home/today")(tb.get_home_today)
        with TestClient(app) as client:
            for account in ("2", "both", "0", ""):
                self.assertEqual(client.get("/api/home/today", params={"account": account}).status_code, 400)
            with patch.object(tb, "_build_position_rows", side_effect=RuntimeError("broken source")):
                response = client.get("/api/home/today?refresh=1")
            self.assertEqual(response.status_code, 200)
            self.assertIn("build", response.json()["unavailable"])
            self.assertEqual(response.json()["membership"]["D"], "actions")

    def test_failed_earnings_does_not_promote_unknown_to_action(self):
        with patch.object(tb, "_earnings_next_date", side_effect=LookupError()):
            result = self.payload()
        self.assertIn("earnings", result["unavailable"])
        self.assertFalse(result["sections"]["actions"])
        self.assertEqual(set(result["membership"].values()), {"waiting"})

    def test_each_failing_source_remains_serializable(self):
        for name, section in (("_assistant_snapshot", "portfolio"), ("load_scanner_cache", "scanner"),
                              ("load_dip_scores", "dca"), ("_dash_settings", "settings")):
            with self.subTest(source=name), patch.object(tb, name, side_effect=RuntimeError("unavailable")):
                result = self.payload()
                self.assertIn(section, result["unavailable"])
                json.dumps(result, allow_nan=False)

    def test_no_nan_and_unknown_cash_never_funds_actions(self):
        self.snapshot["summary"].update(cash=float("nan"), equity=float("inf"))
        result = self.payload()
        json.dumps(result, allow_nan=False)
        self.assertIsNone(result["summary"]["cash_free_after_orders"])
        self.assertFalse(result["sections"]["actions"])
        self.assertIn("cash", result["unavailable"])

    def test_cache_ttl_refresh_and_no_external_fetch(self):
        one = self.payload(refresh=0)
        two = self.payload(refresh=0)
        self.assertEqual(one, two)
        self.assertEqual(tb._assistant_snapshot.call_count, 1)
        self.payload(refresh=1)
        self.assertEqual(tb._assistant_snapshot.call_count, 2)
        tb.get_portfolio.assert_not_called()
        for call in tb._earnings_next_date.call_args_list:
            self.assertEqual(call.kwargs, {"refresh": 0, "cache_only": True})

    def test_earnings_cache_only_never_falls_through_to_network(self):
        with (patch.object(tb, "_finviz_upcoming_earnings", return_value=None),
              patch.object(tb, "_read_ticker_json_cache", return_value=None),
              patch.object(tb, "_finviz_elite_quote", return_value=None),
              patch.object(tb, "EARNINGS_SYMBOL_DIR", Path(tempfile.mkdtemp())),
              patch.object(tb, "_earnings_next_date_uncached", side_effect=AssertionError("network")) as net):
            with self.assertRaises(LookupError):
                self.real_earnings("MSFT", refresh=0, cache_only=True)
            net.assert_not_called()



class ChartEventsRegressionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_dir = tb.CHART_EVENTS_DIR
        tb.CHART_EVENTS_DIR = Path(self.tmp.name)
        tb._chart_events_failed_until.clear()

    def tearDown(self):
        tb.CHART_EVENTS_DIR = self.old_dir
        tb._chart_events_failed_until.clear()
        self.tmp.cleanup()

    @staticmethod
    def _response(events):
        class Response:
            def raise_for_status(self): pass
            def json(self): return {"chartEvents": events}
        return Response()

    def test_merge_keeps_old_and_appends_new_with_five_year_cutoff(self):
        today = date(2026, 10, 24)
        old = {"type":"D", "date":"2024-01-01", "ordinary":0.2, "special":None, "id":"old"}
        old_outside = {"type":"D", "date":"2021-01-01", "ordinary":0.3, "special":None, "id":"ancient"}
        new = {"eventType":"chartEvent/dividends", "dateTimestamp":int(datetime(2025, 1, 2, tzinfo=timezone.utc).timestamp()), "ordinary":0.4}
        merged = tb._merge_chart_events([old, old_outside], [new], today=today)
        self.assertEqual([event["date"] for event in merged], ["2024-01-01", "2025-01-02"])

    def test_upcoming_earnings_is_replaced_by_reported_actual(self):
        today = date(2026, 10, 24)
        ts = int(datetime(2026, 10, 20, tzinfo=timezone.utc).timestamp())
        upcoming = {"eventType":"chartEvent/earnings", "dateTimestamp":ts, "fiscalPeriod":"Q3 2026", "epsEstimate":1.2, "salesEstimate":20}
        actual = {**upcoming, "epsActual":1.4, "salesActual":21}
        old = tb._normalize_chart_event(upcoming, today=today)
        new = tb._normalize_chart_event(actual, today=today)
        merged = tb._merge_chart_events([old], [new], today=today)
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["eps_actual"], 1.4)
        self.assertFalse(merged[0]["upcoming"])

    def test_entity_decode_and_nonfinite_values(self):
        event = tb._normalize_chart_event({"eventType":"chartEvent/ratings", "dateTimestamp":1792800000,
                                           "analyst":"A &amp; B", "action":"Buy &rarr; Hold"})
        self.assertEqual(event["analyst"], "A & B")
        self.assertEqual(event["action"], "Buy → Hold")
        earnings = tb._normalize_chart_event({"eventType":"chartEvent/earnings", "dateTimestamp":1792800000,
                                               "epsActual":float("nan")})
        self.assertIsNone(earnings["eps_actual"])

    def test_nested_ratings_from_real_finviz_shape(self):
        raw = {"dateTimestamp": 1792555200, "eventType": "chartEvent/ratings", "ratings": [
            {"action": "Upgrade", "analyst": "Robert W. Baird", "rating": "Neutral &rarr; Outperform", "targetPrice": "$675"},
            {"action": "Reiterated", "analyst": "Citi", "rating": "Buy", "targetPrice": "$700"}]}
        event = tb._normalize_chart_event(raw)
        self.assertEqual(event["analyst"], "Robert W. Baird")
        self.assertEqual([r["analyst"] for r in event["ratings"]], ["Robert W. Baird", "Citi"])
        self.assertEqual(event["ratings"][0]["rating"], "Neutral → Outperform")
        broken = {"type": "R", "date": "2026-10-20", "id": "x", "analyst": None}
        merged = tb._merge_chart_events([broken], [raw], today=date(2026, 10, 24))
        self.assertEqual(len(merged), 1)
        self.assertEqual(len(merged[0]["ratings"]), 2)

    def test_suffix_is_rejected_without_network(self):
        with patch.object(tb.requests, "get") as get:
            result = tb._get_chart_events("SAP.DE")
        get.assert_not_called()
        self.assertEqual(result["events"], [])
        self.assertEqual(result["reason"], "unsupported_market_suffix")

    def test_failed_refresh_returns_stored_stale_data(self):
        now = datetime(2026, 10, 24, tzinfo=timezone.utc)
        stored = {"type":"D", "date":"2025-01-01", "ordinary":0.2, "special":None, "id":"old"}
        tb._atomic_write_json(tb.CHART_EVENTS_DIR / "AAPL.json", {"symbol":"AAPL", "events":[stored], "fetched_at":"2026-10-22T00:00:00+00:00"})
        with patch.object(tb, "_fetch_finviz_chart_events", side_effect=RuntimeError("offline")):
            result = tb._get_chart_events("AAPL", now=now)
        self.assertTrue(result["stale"])
        self.assertEqual(result["events"], [stored])

    def test_throttle_skips_refresh_for_24_hours_and_query_defaults_are_not_passed(self):
        now = datetime(2026, 10, 24, tzinfo=timezone.utc)
        payload = [{"eventType":"chartEvent/split", "dateTimestamp":1792800000, "split":"2:1"}]
        with patch.object(tb, "_fetch_finviz_chart_events", return_value=payload) as fetch:
            tb._get_chart_events("AAPL", now=now)
            tb._get_chart_events("AAPL", now=now + timedelta(hours=23))
            self.assertEqual(fetch.call_count, 1)
            self.assertEqual(fetch.call_args.args, ("AAPL",))
            tb._get_chart_events("AAPL", now=now + timedelta(hours=24, seconds=1))
            self.assertEqual(fetch.call_count, 2)

    def test_cooldown_failure_avoids_repeat_and_stays_stale(self):
        now = datetime(2026, 10, 24, tzinfo=timezone.utc)
        tb._atomic_write_json(tb.CHART_EVENTS_DIR / "AAPL.json", {"symbol":"AAPL", "events":[], "fetched_at":"2026-10-22T00:00:00+00:00"})
        with patch.object(tb, "_fetch_finviz_chart_events", side_effect=RuntimeError("offline")) as fetch:
            self.assertTrue(tb._get_chart_events("AAPL", now=now)["stale"])
            self.assertTrue(tb._get_chart_events("AAPL", now=now + timedelta(minutes=2))["stale"])
            self.assertEqual(fetch.call_count, 1)

    def test_endpoint_failure_is_200_and_exposes_stale_payload(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        app = FastAPI()
        app.get("/api/chart-events/{symbol}")(tb.get_chart_events)
        tb._atomic_write_json(tb.CHART_EVENTS_DIR / "AAPL.json", {"symbol":"AAPL", "events":[], "fetched_at":"2026-10-22T00:00:00+00:00"})
        with patch.object(tb, "_fetch_finviz_chart_events", side_effect=RuntimeError("offline")):
            with TestClient(app) as client:
                response = client.get("/api/chart-events/AAPL")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["stale"])
        self.assertNotIn("nan", response.text.lower())

    def test_query_default_direct_call_and_force_refresh(self):
        tb._atomic_write_json(tb.CHART_EVENTS_DIR / "AAPL.json", {"symbol":"AAPL", "events":[], "fetched_at":datetime.now(timezone.utc).isoformat()})
        with patch.object(tb, "_fetch_finviz_chart_events", return_value=[]) as fetch:
            tb.get_chart_events("AAPL")
            self.assertEqual(fetch.call_count, 0)
            tb.get_chart_events("AAPL", refresh=1)
            self.assertEqual(fetch.call_count, 1)


class AssistantExportRegressionTests(unittest.TestCase):
    def test_export_has_versioned_schema_and_redacts_internal_ids(self):
        zone = {"timeframe": "weekly", "bars": 52, "ema20_dist_pct": None,
                "pos_52w": 0.75, "atr_pct": 3.25}
        snapshot = {
            "ts": 1_784_000_000,
            "summary": {"cash": 100, "invested": 200, "equity": 320, "total_pnl": 20, "daily_pnl": 2},
            "data": [{
                "positionId": 999, "symbol": "AAPL", "name": "Apple", "type": "Stock",
                "amount": 200, "pnl": 20, "pnlPct": 10, "openRate": 100,
                "currentRate": 110, "openDateTime": "2026-07-01T12:00:00Z",
            }, {"symbol": "BTC", "name": "Bitcoin", "type": "Crypto", "amount": 50, "pnl": 5}],
            "orders": [{"orderId": 555, "symbol": "MSFT", "type": "Stock", "kind": "limit", "isBuy": True, "rate": 400, "amount": 50}],
        }
        requested_accounts: list[str] = []

        def _snapshot(account):
            requested_accounts.append(account)
            return snapshot if account == "1" else {}

        with (
            patch.object(tb, "_assistant_snapshot", side_effect=_snapshot),
            patch.object(tb, "load_dip_scores", return_value={
                "AAPL": {"rank": 1, "total": 105, "fa": 70, "ta": 35, "label": "VERY STRONG"},
                "MSFT": {"rank": 2, "total": 95, "fa": 65, "ta": 30, "label": "STRONG"},
                "CTSH": {"rank": 3, "total": 100, "fa": 67, "ta": 33, "label": "VERY STRONG"},
            }),
            patch.object(tb, "load_scanner_cache", return_value={"results": [
                {"ticker": "AAPL", "entry_zone": zone, "recent_signal": {"score": 3, "tier": "buy"}, "chart_health": {"daily": {"status": "Bad"}}},
                {"ticker": "MSFT", "name": "Microsoft", "recent_signal": {"score": 3, "tier": "buy"}},
            ]}),
            patch.object(tb, "get_investor_inbox", return_value={"generated_at": "now", "items": [{"ticker": "AAPL", "kinds": ["dca", "broken"], "priority": 10, "reasons": [{"title": "Graf potrebuje kontrolu"}]}]}),
            patch.object(tb, "get_earnings_calendar_view", return_value={"items": [{"ticker": "AAPL", "date": "2026-07-15", "days": 4, "in_portfolio": True}]}),
            patch.object(tb, "_read_watchlist_file", return_value=[]),
            patch.object(tb, "_load_position_classes", return_value={}),
        ):
            payload = tb.get_assistant_export()
            with patch.object(tb, "get_portfolio", return_value={"positions": snapshot["data"]}):
                build_rows = tb.get_build_candidates(account="1", refresh=0)["positions"]
            self.assertEqual(payload["positions"][0]["build"]["readiness"], build_rows[0]["readiness"])
            self.assertEqual(payload["positions"][0]["build"]["readiness_reason"], build_rows[0]["readiness_reason"])

        self.assertEqual(payload["schema_version"], "1.7")
        self.assertEqual(payload["positions"][0]["entry_zone"], zone)
        self.assertNotIn("entry_zone", payload["positions"][0]["build"])
        # Účty sa nikdy nezlučujú — účet 2 je iná stratégia (Nelkin, ~15 rokov).
        self.assertEqual(requested_accounts, ["1"])
        self.assertEqual(payload["analysis_scope"]["account"], "1")
        self.assertFalse(payload["analysis_scope"]["accounts_merged"])
        self.assertEqual(payload["positions"][0]["ticker"], "AAPL")
        self.assertEqual(payload["positions"][0]["earnings"]["date"], "2026-07-15")
        self.assertEqual(payload["positions"][0]["dca_context"]["change_from_last_entry_pct"], 10.0)
        self.assertEqual(payload["positions"][0]["build"], {
            "position_class": None, "target_weight": None, "target_source": None,
            "gap_pct": None, "state": "unclassified",
            "readiness": "no_data", "readiness_reason": "chýba trieda",
        })
        self.assertNotIn("dca_drawdown_from_last_entry_pct", payload["positions"][0]["dca_context"])
        self.assertEqual(payload["attention_items"][0]["action_type"], "chart_review")
        self.assertEqual(payload["analysis_scope"]["exclude_crypto_from_export"], True)
        self.assertEqual(payload["portfolio_summary"]["positions_count_total"], 2)
        self.assertEqual(payload["portfolio_summary"]["positions_count_exported"], 1)
        self.assertEqual(payload["portfolio_summary"]["positions_count_excluded_crypto"], 1)
        self.assertEqual(payload["portfolio_summary"]["cash_reserved_for_orders"], 50.0)
        self.assertEqual(payload["portfolio_summary"]["cash_free_after_orders"], 50.0)
        self.assertEqual(payload["new_candidates_priority"][0]["ticker"], "MSFT")
        self.assertTrue(payload["new_candidates_priority"][0]["passes_dip_threshold"])
        self.assertEqual(payload["top_ranked_not_selected"][0], {"ticker": "CTSH", "dip_rank": 3, "dip_score": 100, "reason": "not_in_scanner_cache"})
        self.assertNotIn("weekly_plan", payload)
        self.assertNotIn("investor_inbox", payload)
        self.assertNotIn("notes", payload)
        self.assertEqual(payload["pending_orders"][0]["ticker"], "MSFT")
        rendered = json.dumps(payload)
        self.assertNotIn("positionId", rendered)
        self.assertNotIn("orderId", rendered)

    def test_export_rejects_non_account_scope(self):
        for account in ("0", "3", "1,2", "all"):
            with self.assertRaises(HTTPException) as caught:
                tb.get_assistant_export(account=account)
            self.assertEqual(caught.exception.status_code, 400)

    def test_solvency_comes_from_insights_cache_and_never_fetches(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache_dir = Path(tmp)
            (cache_dir / "AAPL.json").write_text(json.dumps({
                "fetched_at": datetime.now(timezone.utc).isoformat(),
                "solvency": {"net_debt_to_ebitda": 1.4, "interest_coverage": 22.5,
                             "current_ratio": 0.95, "source": "finnhub"},
            }), encoding="utf-8")
            with patch.object(tb, "YAHOO_INSIGHTS_DIR", cache_dir):
                found = tb._assistant_solvency("AAPL")
                # Ticker bez cache je "neviem", nie prázdny zdravý súvahový list.
                missing = tb._assistant_solvency("NVDA")
        self.assertEqual(found["net_debt_to_ebitda"], 1.4)
        self.assertEqual(found["interest_coverage"], 22.5)
        self.assertEqual(found["data_age_days"], 0)
        self.assertEqual(missing, {})

    def test_solvency_composite_matches_2026_08_15_validation_dataset(self):
        # These are the owner's observed figures: only the three complete triples
        # are attention findings, not the growth-company coverage false positives.
        dataset = {
            "NCLH": (2.25, 6.61, 0.21), "CHTR": (2.40, 6.05, 0.39),
            "FOUR": (1.69, 3.15, 1.66), "NET": (-5.52, 0.2, 5.0),
            "PLTR": (-1.78, 0.0, 7.11), "WDAY": (-2.54, 0.4, 2.5),
            "MOH": (0.97, 1.0, 2.1),
        }
        settings = dict(tb.DASH_SETTINGS_DEFAULTS)
        with patch.object(tb, "_ticker_sector_etf_cached_only", return_value=("XLK", "Software")):
            verdicts = {
                symbol: tb._assistant_solvency_verdict(symbol, {
                    "interest_coverage": coverage, "debt_to_equity": debt_equity,
                    "current_ratio": current_ratio,
                }, settings)
                for symbol, (coverage, debt_equity, current_ratio) in dataset.items()
            }
        self.assertEqual({symbol for symbol, verdict in verdicts.items() if verdict["flag"]}, {"NCLH", "CHTR", "FOUR"})
        self.assertTrue(all(verdicts["FOUR"]["conditions"].values()))
        self.assertFalse(verdicts["PLTR"]["flag"])
        self.assertEqual(verdicts["PLTR"]["status"], "clear")

    def test_solvency_financials_are_exempt(self):
        with patch.object(tb, "_ticker_sector_etf_cached_only", return_value=("XLF", "Banks")):
            verdict = tb._assistant_solvency_verdict("NU", {
                "interest_coverage": 1.0, "debt_to_equity": 4.17, "current_ratio": 0.20,
            }, tb.DASH_SETTINGS_DEFAULTS)
        self.assertFalse(verdict["flag"])
        self.assertEqual(verdict["status"], "exempt_financials")
        self.assertIn("not comparable", verdict["reason"])

    def test_solvency_missing_metrics_are_unknown(self):
        with patch.object(tb, "_ticker_sector_etf_cached_only", return_value=("XLK", "Software")):
            verdict = tb._assistant_solvency_verdict("NET", {
                "interest_coverage": 1.0, "debt_to_equity": 4.0,
            }, tb.DASH_SETTINGS_DEFAULTS)
        self.assertFalse(verdict["flag"])
        self.assertEqual(verdict["status"], "unknown")
        self.assertEqual(verdict["missing_metrics"], ["current_ratio"])
        self.assertIsNone(verdict["conditions"]["current_ratio_below_max"])

    def test_exported_position_keeps_unknown_solvency_verdict_without_cache(self):
        with (
            patch.object(tb, "_assistant_solvency", return_value={}),
            patch.object(tb, "_ticker_sector_etf_cached_only", return_value=(None, None)),
        ):
            position = tb._assistant_export_position(
                "COLD", [], {}, {}, {}, tb.DASH_SETTINGS_DEFAULTS, 0, 0,
            )
        verdict = position["solvency"]["verdict"]
        self.assertEqual(verdict["status"], "unknown")
        self.assertFalse(verdict["flag"])
        self.assertEqual(verdict["missing_metrics"], ["interest_coverage", "debt_to_equity", "current_ratio"])

    def test_solvency_unknown_sector_cannot_fire(self):
        with patch.object(tb, "_ticker_sector_etf_cached_only", return_value=(None, None)):
            verdict = tb._assistant_solvency_verdict("NCLH", {
                "interest_coverage": 2.25, "debt_to_equity": 6.61, "current_ratio": 0.21,
            }, tb.DASH_SETTINGS_DEFAULTS)
        self.assertFalse(verdict["flag"])
        self.assertEqual(verdict["status"], "sector_unknown")

    def test_dca_context_can_be_eligible_without_chart_blockers(self):
        position = tb._assistant_export_position(
            "AAPL",
            [{"symbol": "AAPL", "name": "Apple", "type": "Stock", "amount": 100, "pnl": -20,
              "pnlPct": -20, "openRate": 100, "currentRate": 80, "openDateTime": "2026-07-01T12:00:00Z"}],
            {"recent_signal": {"score": 3, "tier": "buy"}, "chart_health": {"daily": {"status": "Good"}, "weekly": {"status": "Good"}}},
            {"total": 100, "rank": 1},
            {}, {"dca_loss_pct": 15, "dca_last_tranche_pct": 20, "dca_dip_min": 90}, 1000, 100,
            {"position_class": "CORE", "target_weight": 60, "target_source": "manual", "gap_pct": 40, "state": "build", "readiness": "no_data", "readiness_reason": "málo týždennej histórie"},
        )
        self.assertEqual(position["dca_context"]["status"], "eligible")
        self.assertEqual(position["dca_context"]["dca_drawdown_from_last_entry_pct"], -20.0)
        self.assertEqual(position["build"], {
            "position_class": "CORE", "target_weight": 60, "target_source": "manual",
            "gap_pct": 40, "state": "build",
            "readiness": "no_data", "readiness_reason": "málo týždennej histórie",
        })

    def test_dca_last_tranche_rule_rejects_four_ttd_shape(self):
        # Documented FOUR/TTD failure shape: aggregate loss, but newest tranche is profitable.
        state = tb._dca_trigger_state([
            {"amount": 100, "pnl": -30, "pnlPct": -30, "openDateTime": "2026-01-01T00:00:00Z"},
            {"amount": 100, "pnl": 7.2, "pnlPct": 7.2, "openDateTime": "2026-08-01T00:00:00Z"},
        ], 100, {}, {"dca_loss_pct": 15, "dca_last_tranche_pct": 20, "dca_dip_min": 95})
        self.assertEqual(state["portfolio_pnl_pct"], -11.4)
        self.assertFalse(state["trigger_met"])
        self.assertEqual(state["status"], "not_eligible")

    def test_dca_last_tranche_at_threshold_with_dip_is_candidate(self):
        state = tb._dca_trigger_state([
            {"amount": 100, "pnl": -20, "pnlPct": -20, "openDateTime": "2026-08-01T00:00:00Z"},
        ], 95, {}, {"dca_loss_pct": 15, "dca_last_tranche_pct": 20, "dca_dip_min": 95})
        self.assertTrue(state["trigger_met"])
        self.assertEqual(state["status"], "eligible")

    def test_dca_missing_latest_lot_data_is_explicit_unknown(self):
        state = tb._dca_trigger_state([
            {"amount": 100, "pnl": -30, "openDateTime": "2026-08-01T00:00:00Z"},
        ], 100, {}, {"dca_loss_pct": 15, "dca_last_tranche_pct": 20, "dca_dip_min": 95})
        self.assertEqual(state["status"], "unknown")
        self.assertFalse(state["trigger_met"])

    def test_dca_route_and_export_share_same_verdict(self):
        lots = [
            {"symbol": "FOUR", "name": "Four", "type": "Stock", "amount": 100, "pnl": -30,
             "pnlPct": -30, "openDateTime": "2026-01-01T00:00:00Z"},
            {"symbol": "FOUR", "name": "Four", "type": "Stock", "amount": 100, "pnl": 7.2,
             "pnlPct": 7.2, "openDateTime": "2026-08-01T00:00:00Z"},
        ]
        settings = {**tb.DASH_SETTINGS_DEFAULTS, "dca_dip_min": 95, "dca_last_tranche_pct": 20}
        with (
            patch.object(tb, "get_portfolio", return_value={"positions": lots, "summary": {}}),
            patch.object(tb, "load_dip_scores", return_value={"FOUR": {"total": 100}}),
            patch.object(tb, "_dash_settings", return_value=settings),
            patch.object(tb, "_load_position_classes", return_value={}),
        ):
            card = tb.get_dca_candidates(account="1")
        exported = tb._assistant_export_position("FOUR", lots, {}, {"total": 100}, {}, settings, 1000, 200)
        self.assertEqual(card["candidates"], [])
        self.assertEqual(exported["dca_context"]["status"], "not_eligible")

    def test_dca_route_and_export_agree_when_chart_health_is_bad(self):
        """Rovnaké vstupy musia dať rovnaký verdikt aj pri pokazenom grafe.

        Karta pôvodne posielala helperu prázdny chart_state, takže pri
        `daily_bad` hlásila `eligible`, kým export `conditional` — tá istá
        funkcia, iné vstupy. Tento test to drží zamknuté."""
        lots = [
            {"symbol": "MU", "name": "Micron", "type": "Stock", "amount": 100, "pnl": -25,
             "pnlPct": -25, "openDateTime": "2026-08-01T00:00:00Z"},
        ]
        settings = {**tb.DASH_SETTINGS_DEFAULTS, "dca_dip_min": 95, "dca_last_tranche_pct": 20}
        scanner_cache = {"results": [{"ticker": "MU", "chart_health": {
            "daily": {"status": "Bad"}, "weekly": {"status": "OK"}}}]}
        with (
            patch.object(tb, "get_portfolio", return_value={"positions": lots, "summary": {}}),
            patch.object(tb, "load_dip_scores", return_value={"MU": {"total": 110}}),
            patch.object(tb, "_dash_settings", return_value=settings),
            patch.object(tb, "_load_position_classes", return_value={}),
            patch.object(tb, "load_scanner_cache", return_value=scanner_cache),
        ):
            # Priame volanie route obchádza FastAPI, takže Query defaulty treba dodať ručne.
            card = tb.get_dca_candidates(account="1", loss_pct=15, dip_min=95, max_weight=10, refresh=0)
        chart_state = tb._assistant_chart_state(scanner_cache["results"][0])
        exported = tb._assistant_export_position(
            "MU", lots, scanner_cache["results"][0], {"total": 110}, {}, settings, 1000, 200)

        self.assertEqual(len(card["candidates"]), 1)
        self.assertEqual(card["candidates"][0]["dca_status"], "conditional")
        self.assertEqual(exported["dca_context"]["status"], "conditional")
        self.assertEqual(card["candidates"][0]["dca_status"],
                         exported["dca_context"]["status"])

    def test_weight_helper_keeps_build_weight_identical(self):
        rows, book_value, _ = tb._build_position_rows([
            {"symbol": "AAPL", "type": "Stock", "amount": 2000, "pnl": 0},
            {"symbol": "VWCE", "type": "ETF", "amount": 2000, "pnl": 0},
            {"symbol": "BTC", "type": "Crypto", "amount": 26000, "pnl": 0},
        ])
        self.assertEqual(book_value, 4000)
        self.assertEqual(tb._position_weight(2000, book_value), 50.0)
        self.assertEqual(next(row for row in rows if row["symbol"] == "AAPL")["weight_pct"], 50.0)


class FairValueRegressionTests(unittest.TestCase):
    def test_fair_value_models_require_positive_fundamentals(self):
        payload = tb._build_fair_value_payload(
            "AAPL", {"c": 100},
            {"epsAnnual": 5, "bookValuePerShareAnnual": 20,
             "freeCashFlowPerShareAnnual": 6, "epsGrowth5Y": 12, "pegTTM": 1.1},
            {"targetMean": 120, "targetLow": 95, "targetHigh": 140},
        )
        self.assertIn("graham", payload["models"])
        self.assertIn("lynch", payload["models"])
        self.assertIn("dcf", payload["models"])
        self.assertEqual(payload["summary"]["status"], "within_range")
        self.assertGreater(payload["models"]["dcf"]["high"], payload["models"]["dcf"]["low"])

    def test_fair_value_skips_loss_making_models(self):
        payload = tb._build_fair_value_payload(
            "LOSS", {"c": 10},
            {"epsAnnual": -2, "bookValuePerShareAnnual": 5, "freeCashFlowPerShareAnnual": -1}, {},
        )
        self.assertEqual(payload["models"], {})
        self.assertEqual(payload["summary"]["status"], "unavailable")

    def test_fair_value_allows_missing_free_cash_flow(self):
        payload = tb._build_fair_value_payload(
            "NOCF", {"c": 50},
            {"epsAnnual": 4, "bookValuePerShareAnnual": 10, "epsGrowth5Y": 12}, {},
        )
        self.assertIn("graham", payload["models"])
        self.assertNotIn("lynch", payload["models"])
        self.assertNotIn("dcf", payload["models"])

    def test_fair_value_excludes_incompatible_growth_heuristics(self):
        payload = tb._build_fair_value_payload(
            "AMD", {"c": 557.99},
            {"epsAnnual": 0.46, "bookValuePerShareAnnual": 4.8,
             "epsGrowth5Y": 30, "pegTTM": 3.0},
            {"targetMean": 504.04},
        )
        self.assertIn("analyst_target", payload["models"])
        self.assertNotIn("graham", payload["models"])
        self.assertNotIn("lynch", payload["models"])
        self.assertEqual(payload["summary"]["status"], "insufficient_models")
        self.assertEqual(payload["summary"]["range_model_count"], 0)


class ScannerUniverseRegressionTests(unittest.TestCase):
    def test_held_only_symbols_are_normalized_filtered_and_sorted_after_dip(self):
        with (
            patch.object(tb, "load_dip_scores", return_value={"MSFT": {}, "AAPL": {}}),
            patch.object(tb, "_get_portfolio_holdings", return_value={
                " vti ": {}, "brk.b": {}, "BRK.B": {}, "abc-d": {},
                "bad/sym": {}, "TOOLONGSYMBOL123": {}, "": {}, None: {},
            }),
        ):
            self.assertEqual(tb.scanner_universe_from_dip(), (
                ["MSFT", "AAPL", "ABC-D", "BRK.B", "VTI"],
                "DIP import + portfólio", "dip_import",
            ))

    def test_held_symbol_in_import_is_not_duplicated(self):
        with (
            patch.object(tb, "load_dip_scores", return_value={"MSFT": {}, "AAPL": {}}),
            patch.object(tb, "_get_portfolio_holdings", return_value={" aapl ": {}}),
        ):
            self.assertEqual(tb.scanner_universe_from_dip(), (
                ["MSFT", "AAPL"], "DIP import", "dip_import",
            ))

    def test_dip_cap_does_not_exclude_holdings(self):
        cap = tb.SCANNER_DIP_UNIVERSE_MAX
        imported = {f"T{i:04d}": {} for i in range(cap + 5)}
        held_beyond_cap = f"T{cap:04d}"
        with (
            patch.object(tb, "load_dip_scores", return_value=imported),
            patch.object(tb, "_get_portfolio_holdings", return_value={
                "VTI": {}, held_beyond_cap: {},
            }),
        ):
            self.assertEqual(tb.scanner_universe_from_dip(), (
                list(imported)[:cap] + [held_beyond_cap, "VTI"],
                "DIP import + portfólio", "dip_import",
            ))

    def test_empty_or_raising_holdings_preserve_original_universe(self):
        for imported, expected in (
            ({"MSFT": {}, "aapl": {}, "AAPL": {}, "_meta": {}, "bad/sym": {}},
             (["MSFT", "AAPL"], "DIP import", "dip_import")),
            ({}, (tb.NASDAQ100_TICKERS[:], "Nasdaq-100 fallback", "nasdaq100")),
        ):
            for raises in (False, True):
                with (
                    self.subTest(imported=bool(imported), raises=raises),
                    patch.object(tb, "load_dip_scores", return_value=imported),
                    patch.object(tb, "_get_portfolio_holdings", return_value={},
                                 side_effect=RuntimeError("cache unavailable") if raises else None),
                ):
                    self.assertEqual(tb.scanner_universe_from_dip(), expected)

    def test_nasdaq_fallback_also_appends_holdings_without_mutating_constant(self):
        with (
            patch.object(tb, "load_dip_scores", return_value={}),
            patch.object(tb, "NASDAQ100_TICKERS", ["MSFT", "AAPL"]),
            patch.object(tb, "_get_portfolio_holdings", return_value={"VTI": {}, "AAPL": {}}),
        ):
            self.assertEqual(tb.scanner_universe_from_dip(), (
                ["MSFT", "AAPL", "VTI"], "Nasdaq-100 fallback + portfólio", "nasdaq100",
            ))
            self.assertEqual(tb.NASDAQ100_TICKERS, ["MSFT", "AAPL"])


class ScannerVisibilityRegressionTests(unittest.TestCase):
    def test_high_dip_title_is_visible_without_recent_signal(self):
        self.assertTrue(tb._include_scanner_result(
            {"ticker": "CTSH", "recent_signal": None}, {"CTSH": {"total": 85}}
        ))
        self.assertFalse(tb._include_scanner_result(
            {"ticker": "LOW", "recent_signal": None}, {"LOW": {"total": 84}}
        ))
        self.assertTrue(tb._include_scanner_result(
            {"ticker": "SIG", "recent_signal": {"score": 2}}, {"SIG": {"total": 10}}
        ))

    def test_held_position_is_kept_without_signal_or_dip(self):
        row = {"ticker": "LMT", "recent_signal": None}
        self.assertFalse(tb._include_scanner_result(row, {}))
        self.assertTrue(tb._include_scanner_result(row, {}, frozenset({"LMT"})))
        self.assertFalse(tb._include_scanner_result(
            {"ticker": "LOW", "recent_signal": None}, {"LOW": {"total": 84}}, frozenset({"LMT"})
        ))

    def test_scanner_passes_held_symbols_to_the_result_filter(self):
        src = (Path(__file__).parent / "backend" / "trading_backend.py").read_text(encoding="utf-8")
        self.assertIn("_include_scanner_result(row, dip_scores, held_symbols)", src)
        with patch.object(tb, "_get_portfolio_holdings", return_value={"lmt": {}, "NU": {}}):
            self.assertEqual(tb._scanner_held_symbols(), frozenset({"LMT", "NU"}))
        with patch.object(tb, "_get_portfolio_holdings", side_effect=RuntimeError("cache down")):
            self.assertEqual(tb._scanner_held_symbols(), frozenset())

    def test_high_dip_row_without_signal_sorts_safely(self):
        rows = [
            {"ticker": "WATCH", "dip_total": 80, "setup_score": 2, "recent_signal": None},
            {"ticker": "SIGNAL", "dip_total": 90, "setup_score": 3, "recent_signal": {"date": "2026-07-11"}},
        ]
        ranked = sorted(rows, key=tb._scanner_result_sort_key, reverse=True)
        self.assertEqual([row["ticker"] for row in ranked], ["SIGNAL", "WATCH"])


class FinvizFetchRegressionTests(unittest.TestCase):
    @staticmethod
    def _html(ticker="AAPL", total=1, headers=None):
        headers = headers or ["No.", "Ticker", "Sales YoY TTM", "EPS YoY TTM", "Market Cap"]
        header_cells = "".join(f"<th>{value}</th>" for value in headers)
        values = {
            "No.": "1",
            "Ticker": f'<a>A</a><a>{ticker}</a>',
            "Sales YoY TTM": "12.5%",
            "EPS YoY TTM": "-",
            "Market Cap": "1,234.5",
            "Company": "Example Inc",
            "Sector": "Technology",
            "Industry": "Software",
            "Country": "USA",
            "P/E": "20.1",
            "Volume": "1,000",
            "Price": "100.5",
            "Change %": "1.2%",
        }
        cells = []
        for header in headers:
            attr = f' data-boxover-ticker="{ticker}"' if header == "Ticker" else ""
            cells.append(f"<td{attr}>{values.get(header, '')}</td>")
        return (
            f"<html><body><div>{total} Total</div>"
            f"<table class=\"screener_table\"><thead><tr><th></th>{header_cells}</tr></thead>"
            f"<tbody><tr><td></td>{''.join(cells)}</tr></tbody></table></body></html>"
        )

    def test_missing_ttm_columns_aborts_before_returning_data(self):
        default_headers = [
            "No.", "Ticker", "Company", "Sector", "Industry", "Country",
            "Market Cap", "P/E", "Volume", "Price", "Change %",
        ]
        calls = []

        def fetch_page(url):
            calls.append(url)
            return self._html(headers=default_headers, total=104)

        with self.assertRaises(HTTPException) as raised:
            tb._fetch_finviz_dataframe(
                ["https://finviz.com/screener?v=150"],
                fetch_page,
                sleep_fn=lambda _seconds: None,
            )
        self.assertEqual(raised.exception.status_code, 401)
        self.assertIn("FINVIZ_COOKIE", raised.exception.detail)
        self.assertEqual(calls, ["https://finviz.com/screener?v=150"])

    def test_ticker_comes_from_data_boxover_attribute(self):
        headers, rows, total = tb._parse_finviz_screener_html(self._html(ticker="AAPL"))
        self.assertEqual(total, 1)
        self.assertEqual(rows[0][headers.index("Ticker")], "AAPL")

    def test_fix_number_matches_percent_blank_and_comma_semantics(self):
        self.assertEqual(tb._finviz_fix_number("12.5%"), 0.125)
        for blank in ("", "-", "—", "N/A"):
            self.assertIsNone(tb._finviz_fix_number(blank))
        self.assertEqual(tb._finviz_fix_number("1,234.50"), 1234.5)
        self.assertEqual(tb._finviz_fix_number(" Example "), " Example ")

    def test_pagination_is_derived_from_total(self):
        base = "https://finviz.com/screener?v=151&f=idx_ndx&o=ticker"
        calls = []
        sleeps = []
        tickers = iter(("FIRST", "SECOND", "LAST"))

        def fetch_page(url):
            calls.append(url)
            return self._html(ticker=next(tickers), total=41)

        frame = tb._fetch_finviz_dataframe(
            [base],
            fetch_page,
            sleep_fn=sleeps.append,
            delay_seconds=2.0,
        )
        self.assertEqual(calls, [base, f"{base}&r=21", f"{base}&r=41"])
        self.assertEqual(sleeps, [2.0, 2.0])
        self.assertEqual(frame["Ticker"].tolist(), ["FIRST", "SECOND", "LAST"])


class RoicFundamentalsRegressionTests(unittest.TestCase):
    class _Response:
        def __init__(self, status_code, payload=None, headers=None):
            self.status_code = status_code
            self._payload = payload
            self.headers = headers or {}

        def json(self):
            return self._payload

    def setUp(self):
        self.original_next_request_at = tb._roic_next_request_at
        tb._roic_next_request_at = 0.0

    def test_qualified_symbol_matches_bare_universe_symbol(self):
        # roic.ai vracia "NASDAQ:CTSH", naše univerzum má "CTSH". Naivné
        # porovnanie celého reťazca nesedelo nikdy a resolúcia ticho vracala
        # None — obohacovanie potom neurobilo nič a fail-soft to skryl.
        for raw, sym in (
            ("NASDAQ:CTSH", "CTSH"), ("CTSH", "CTSH"), ("NYSE:BKNG", "BKNG"),
            ("EPA:TEP", "TEP.PA"), ("XETR:VVSM", "VVSM.DE"),
        ):
            self.assertTrue(tb._roic_symbol_matches(raw, sym), f"{raw} vs {sym}")
        for raw, sym in (("NASDAQ:AAPL", "CTSH"), ("", "CTSH"), (None, "CTSH")):
            self.assertFalse(tb._roic_symbol_matches(raw, sym), f"{raw} vs {sym}")

    def test_ticker_search_sends_bare_base_symbol_and_bounded_limit(self):
        captured = {}

        def fake_get(path, params=None, stop_event=None, **kwargs):
            captured.update({"path": path, "params": params or {}, **kwargs})
            return {"data": [{"symbol": "EPA:TEP", "id": "tkr_x"}]}

        with (
            patch.object(tb, "_roic_get_json", side_effect=fake_get),
            patch.object(tb, "_roic_load_ticker_ids", return_value={}),
            patch.object(tb, "_roic_save_ticker_id"),
        ):
            self.assertEqual(tb._roic_resolve_ticker_id("TEP.PA"), "tkr_x")
        # Yahoo prípona sa do dotazu neposiela a limit nesmie ostať na 500.
        self.assertEqual(captured["params"].get("query"), "TEP")
        self.assertEqual(captured["params"].get("limit"), 25)
        # Search vie vypršať na 20 s — musí mať dlhší timeout a jedno opakovanie.
        self.assertGreaterEqual(captured.get("timeout") or 0, 45)
        self.assertGreaterEqual(captured.get("retries") or 0, 1)

    def tearDown(self):
        tb._roic_next_request_at = self.original_next_request_at

    def test_rate_limit_headers_override_floor_and_wait_until_reset(self):
        with patch.object(tb._time_module, "time", return_value=1000.0):
            tb._roic_apply_rate_headers({
                "x-ratelimit-limit": "5",
                "x-ratelimit-remaining": "0",
                "x-ratelimit-reset": "1040",
            })
            self.assertEqual(tb._roic_next_request_at, 1040.25)
            with patch.object(tb._time_module, "sleep") as sleep:
                self.assertTrue(tb._roic_wait_for_slot())
        sleep.assert_called_once_with(40.25)

    def test_http_400_and_429_are_fail_soft_and_429_waits_for_reset(self):
        for status in (400, 429):
            tb._roic_next_request_at = 0.0
            headers = {
                "x-ratelimit-remaining": "0" if status == 429 else "4",
                "x-ratelimit-reset": "1060",
            }
            response = self._Response(status, {"error": "nope"}, headers)
            with (
                patch.object(tb, "_roic_api_key", return_value="secret"),
                patch.object(tb.requests, "get", return_value=response),
                patch.object(tb._time_module, "time", return_value=1000.0),
                patch.object(tb._time_module, "sleep") as sleep,
            ):
                self.assertIsNone(tb._roic_get_json("/test"))
            if status == 429:
                sleep.assert_called_once_with(60.25)

    def test_fresh_family_cache_skips_network_for_full_ttl(self):
        now = datetime.now(timezone.utc)
        fresh = {
            family: {"fetched_at": now.isoformat(), "fiscal_year": 2025}
            for family in tb.ROIC_RATIO_PATHS
        }
        with tempfile.TemporaryDirectory() as tmp_dir:
            with (
                patch.object(tb, "ROIC_FUNDAMENTALS_DIR", Path(tmp_dir)),
                patch.object(tb, "_roic_get_json") as get_json,
            ):
                tb._roic_atomic_json_write(
                    tb._roic_cache_path("CTSH"), {"symbol": "CTSH", **fresh}
                )
                self.assertTrue(tb._roic_enrich_symbol("CTSH"))
        get_json.assert_not_called()
        self.assertTrue(tb._roic_family_is_fresh(
            fresh, "profitability", now=now.timestamp() + 29 * 24 * 60 * 60
        ))
        self.assertFalse(tb._roic_family_is_fresh(
            fresh, "profitability", now=now.timestamp() + 31 * 24 * 60 * 60
        ))

    def test_ticker_id_map_is_persistent_and_reused_without_search(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            path = Path(tmp_dir) / "roic_ticker_ids.json"
            with patch.object(tb, "ROIC_TICKER_IDS_FILE", path):
                self.assertTrue(tb._roic_save_ticker_id("CTSH", 12345))
                self.assertEqual(json.loads(path.read_text(encoding="utf-8")), {"CTSH": 12345})
                with patch.object(tb, "_roic_get_json") as get_json:
                    self.assertEqual(tb._roic_resolve_ticker_id("ctsh"), 12345)
                get_json.assert_not_called()

    def test_only_dip_100_and_above_is_enriched(self):
        scores = {
            "LOW": {"total": 99.99},
            "EDGE": {"total": 100},
            "HIGH": {"total": 121},
            "_meta": {"count": 3},
        }
        self.assertEqual(tb._roic_top_dip_symbols(scores), ["EDGE", "HIGH"])
        with patch.object(tb, "load_roic_fundamentals") as load:
            low = tb.enrich_with_dip({"ticker": "LOW"}, scores)
            edge = tb.enrich_with_dip({"ticker": "EDGE"}, scores)
        self.assertIsNone(low["roic_fundamentals"])
        self.assertIs(edge["roic_fundamentals"], load.return_value)
        load.assert_called_once_with("EDGE")


class ScannerSchedulingRegressionTests(unittest.TestCase):
    def setUp(self):
        with tb._scanner_lock:
            self.original_state = dict(tb._scanner_state)
            tb._scanner_state.update({
                "running": False,
                "progress": 0,
                "total": 0,
                "current": None,
                "error": None,
                "trigger": None,
            })

    def tearDown(self):
        with tb._scanner_lock:
            tb._scanner_state.clear()
            tb._scanner_state.update(self.original_state)

    def test_automatic_scan_is_due_only_once_per_trading_day(self):
        now = datetime(2026, 7, 24, 23, 30, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as tmp_dir:
            marker = Path(tmp_dir) / "scanner_auto_rescan.json"
            with (
                patch.object(tb, "SCANNER_AUTO_STATE_FILE", marker),
                patch.object(tb, "scanner_universe_from_dip", return_value=(["AAPL"], "DIP import", "dip_import")),
                patch.object(tb.threading, "Thread") as thread_class,
            ):
                due = tb._automatic_scanner_trading_day(now)
                self.assertEqual(due, date(2026, 7, 24))
                first_status, _ = tb._start_nasdaq_scanner(3, trigger="automatic", auto_trading_day=due)
                with tb._scanner_lock:
                    tb._scanner_state["running"] = False
                second_status, _ = tb._start_nasdaq_scanner(3, trigger="automatic", auto_trading_day=due)
                self.assertIsNone(tb._automatic_scanner_trading_day(now))
        self.assertEqual(first_status, "started")
        self.assertEqual(second_status, "already_done")
        thread_class.assert_called_once()

    def test_second_scan_does_not_start_while_first_is_running(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            with (
                patch.object(tb, "SCANNER_AUTO_STATE_FILE", Path(tmp_dir) / "scanner_auto_rescan.json"),
                patch.object(tb, "scanner_universe_from_dip", return_value=(["AAPL"], "DIP import", "dip_import")),
                patch.object(tb.threading, "Thread") as thread_class,
            ):
                first_status, _ = tb._start_nasdaq_scanner(3, trigger="manual")
                second_status, _ = tb._start_nasdaq_scanner(3, trigger="automatic", auto_trading_day=date(2026, 7, 24))

        self.assertEqual(first_status, "started")
        self.assertEqual(second_status, "running")
        thread_class.assert_called_once()
        thread_class.return_value.start.assert_called_once()


class TickerInsightsEarningsRegressionTests(unittest.TestCase):
    class _Response:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

        def raise_for_status(self):
            if self.status_code >= 400:
                raise tb.requests.exceptions.HTTPError(
                    f"HTTP {self.status_code}", response=self
                )

    def test_yahoo_insider_prices_include_sale_range_and_exclude_grant(self):
        now = int(datetime.now(timezone.utc).timestamp())
        qs = {
            "insiderTransactions": {
                "transactions": [
                    {
                        "filerName": "Jane Buyer",
                        "filerRelation": "Chief Executive Officer",
                        "shares": {"raw": 100},
                        "value": {"raw": 17223},
                        "startDate": {"raw": now - 86400},
                        "transactionText": "Purchase at price 172.23 per share.",
                    },
                    {
                        "filerName": "John Seller",
                        "filerRelation": "Director",
                        "shares": {"raw": 200},
                        "value": {"raw": 29141},
                        "startDate": {"raw": now - 172800},
                        "transactionText": "Sale at price 144.45 - 146.96 per share.",
                    },
                    {
                        "filerName": "Grant Recipient",
                        "filerRelation": "Officer",
                        "shares": {"raw": 500},
                        "value": {"raw": 0},
                        "startDate": {"raw": now - 259200},
                        "transactionText": "Stock Award(Grant) at price 0.00 per share.",
                    },
                ],
            },
            "financialData": {"currentPrice": {"raw": 200}},
        }

        insider = tb._insights_parse(qs)["insider"]

        self.assertEqual([t["type"] for t in insider["transactions_2y"]], ["buy", "sell"])
        self.assertEqual(insider["transactions_2y"][0]["price"], 172.23)
        self.assertEqual(insider["transactions_2y"][1]["price"], 145.705)
        self.assertNotIn("Grant Recipient", [t["name"] for t in insider["transactions_2y"]])
        self.assertEqual(insider["avg_buy_price_2y"], 172.23)
        self.assertAlmostEqual(insider["current_vs_avg_buy_pct"], 16.12)

    def test_insider_schedule_marks_repeated_share_count(self):
        transactions = [
            {"date": "2026-01-01", "name": "Same Size", "type": "sell", "shares": 32500},
            {"date": "2026-01-03", "name": "Same Size", "type": "sell", "shares": 32500},
            {"date": "2026-04-20", "name": "Same Size", "type": "sell", "shares": 32500},
        ]

        tb._mark_likely_scheduled_insider_transactions(transactions)

        self.assertTrue(all(t["scheduled_likely"] for t in transactions))
        self.assertEqual(
            {t["scheduled_reason"] for t in transactions},
            {"3× rovnaký objem"},
        )

    def test_insider_schedule_marks_regular_cadence_with_changing_sizes(self):
        transactions = [
            {"date": "2026-01-01", "name": "Monthly Seller", "type": "sell", "shares": 101},
            {"date": "2026-01-01", "name": "Monthly Seller", "type": "sell", "shares": 202},
            {"date": "2026-01-31", "name": "Monthly Seller", "type": "sell", "shares": 303},
            {"date": "2026-03-02", "name": "Monthly Seller", "type": "sell", "shares": 404},
            {"date": "2026-04-01", "name": "Monthly Seller", "type": "sell", "shares": 505},
        ]

        tb._mark_likely_scheduled_insider_transactions(transactions)

        self.assertTrue(all(t["scheduled_likely"] for t in transactions))
        self.assertEqual(
            {t["scheduled_reason"] for t in transactions},
            {"~30 dní"},
        )

    def test_insider_schedule_does_not_mark_two_transactions(self):
        transactions = [
            {"date": "2026-01-01", "name": "Too Few", "type": "sell", "shares": 100},
            {"date": "2026-02-01", "name": "Too Few", "type": "sell", "shares": 100},
        ]

        tb._mark_likely_scheduled_insider_transactions(transactions)

        self.assertTrue(all(not t["scheduled_likely"] for t in transactions))
        self.assertTrue(all(t["scheduled_reason"] is None for t in transactions))

    def test_fmp_earnings_surprises_maps_stable_fields(self):
        response = self._Response(200, [{
            "date": "2026-04-24",
            "symbol": "AAPL",
            "actualEarningResult": "1.65",
            "estimatedEarningResult": "1.50",
        }])
        with (
            patch.dict("os.environ", {"FMP_API_KEY": "testkey123"}),
            patch.object(tb.requests, "get", return_value=response),
        ):
            history, succeeded, error = tb._fmp_earnings_surprises("AAPL")
        self.assertTrue(succeeded)
        self.assertIsNone(error)
        self.assertEqual(history, [{
            "date": "2026-04-24",
            "quarter": "Q2 2026",
            "actual": 1.65,
            "estimate": 1.5,
            "surprise_pct": 10.0,
            "beat": True,
        }])

    def test_finnhub_calendar_retries_once_on_429(self):
        responses = [
            self._Response(429, {}),
            self._Response(200, {"earningsCalendar": []}),
        ]
        with (
            patch.object(tb.requests, "get", side_effect=responses) as get,
            patch.object(tb._time_module, "sleep") as sleep,
        ):
            result = tb._finnhub_earnings_calendar_get(
                "AAPL", "test-token", tb.date(2026, 7, 24)
            )
        self.assertEqual(result.status_code, 200)
        self.assertEqual(get.call_count, 2)
        sleep.assert_called_once_with(1.0)
        self.assertEqual(
            get.call_args_list[0].kwargs["params"]["from"], "2025-06-19"
        )

    def test_failed_eps_sources_use_short_cache_ttl(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache_dir = Path(tmp)
            with (
                patch.object(tb, "YAHOO_INSIGHTS_DIR", cache_dir),
                patch.object(
                    tb, "_insights_fetch_finnhub",
                    side_effect=RuntimeError("calendar unavailable"),
                ) as finnhub,
                patch.object(tb, "_yahoo_quote_summary", return_value={}),
                patch.object(
                    tb, "_fmp_earnings_surprises",
                    return_value=([], False, "HTTP 429"),
                ),
            ):
                first = tb.get_ticker_insights("AAPL", refresh=0)
                self.assertIn("eps_history_error", first)
                path = cache_dir / "AAPL.json"
                cached = json.loads(path.read_text(encoding="utf-8"))
                cached["fetched_at"] = (
                    tb.datetime.now(tb.timezone.utc) - tb.timedelta(hours=2)
                ).isoformat()
                path.write_text(json.dumps(cached), encoding="utf-8")
                tb.get_ticker_insights("AAPL", refresh=0)
        self.assertEqual(finnhub.call_count, 2)

    def test_genuinely_empty_eps_uses_full_cache_ttl(self):
        finnhub_payload = {
            "insider": {
                "buys_90d": 0, "sells_90d": 0,
                "net_value_90d": 0, "recent": [],
            },
            "eps_history": [],
            "_eps_history_fetch_failed": False,
        }
        with tempfile.TemporaryDirectory() as tmp:
            cache_dir = Path(tmp)
            with (
                patch.object(tb, "YAHOO_INSIGHTS_DIR", cache_dir),
                patch.object(
                    tb, "_insights_fetch_finnhub",
                    return_value=finnhub_payload.copy(),
                ) as finnhub,
                patch.object(tb, "_yahoo_quote_summary", return_value=None),
                patch.object(tb, "_fmp_price_target", return_value=None),
                patch.object(
                    tb, "_fmp_earnings_surprises",
                    return_value=([], True, None),
                ),
            ):
                first = tb.get_ticker_insights("AAPL", refresh=0)
                self.assertNotIn("eps_history_error", first)
                path = cache_dir / "AAPL.json"
                cached = json.loads(path.read_text(encoding="utf-8"))
                cached["fetched_at"] = (
                    tb.datetime.now(tb.timezone.utc) - tb.timedelta(hours=2)
                ).isoformat()
                path.write_text(json.dumps(cached), encoding="utf-8")
                tb.get_ticker_insights("AAPL", refresh=0)
        self.assertEqual(finnhub.call_count, 1)

    # ── Yahoo earningsChart (posledná bezplatná vrstva) ──────────────────────
    @staticmethod
    def _yahoo_quarter(fq, reported_fmt, actual, estimate):
        return {
            "date": fq, "fiscalQuarter": fq,
            "actual": {"raw": actual}, "estimate": {"raw": estimate},
            "reportedDate": {"raw": 0, "fmt": reported_fmt},
        }

    def _yahoo_payload(self, rows):
        return {"earnings": {"earningsChart": {"quarterly": rows}}}

    def test_yahoo_chart_uses_report_date_not_fiscal_quarter(self):
        # Jadro pôvodného bugu: marker musí sedieť na dátum zverejnenia,
        # nie na koniec fiškálneho kvartálu (2026-06-30 vs 2026-07-23).
        payload = self._yahoo_payload([
            self._yahoo_quarter("2Q2026", "2026-07-23", 2.99, 2.60324),
        ])
        with patch.object(tb, "_yahoo_quote_summary", return_value=payload):
            history, ok, err = tb._yahoo_earnings_chart("TMUS")
        self.assertTrue(ok)
        self.assertIsNone(err)
        self.assertEqual(history, [{
            "date": "2026-07-23",
            "quarter": "Q2 2026",
            "actual": 2.99,
            "estimate": 2.60324,
            "surprise_pct": 14.9,
            "beat": True,
        }])

    def test_yahoo_chart_keeps_all_rows_filtering_is_central(self):
        # Zdroj nefiltruje — dôveryhodnosť porovnania rieši get_ticker_insights.
        payload = self._yahoo_payload([
            self._yahoo_quarter("4Q2025", "2026-02-04", 2.82, 2.64089),
            self._yahoo_quarter("2Q2026", "2026-07-22", 9.11, 2.91149),
        ])
        with patch.object(tb, "_yahoo_quote_summary", return_value=payload):
            history, ok, _ = tb._yahoo_earnings_chart("GOOG")
        self.assertTrue(ok)
        self.assertEqual([h["date"] for h in history],
                         ["2026-02-04", "2026-07-22"])

    def test_untrusted_comparison_keeps_event_but_voids_verdict(self):
        # GOOG Q2 2026: AV aj Yahoo nezávisle hlásia 9.11 vs ~2.9 (+213 %), teda
        # reálne GAAP EPS proti non-GAAP konsenzu. Marker musí ZOSTAŤ (výsledky
        # sa naozaj konali), ale beat/surprise sa nesmie tvrdiť.
        finnhub_payload = {
            "insider": {"buys_90d": 0, "sells_90d": 0,
                        "net_value_90d": 0, "recent": []},
            "eps_history": [
                {"date": "2026-02-04", "quarter": "Q4 2025", "actual": 2.82,
                 "estimate": 2.64, "surprise_pct": 6.8, "beat": True},
                {"date": "2026-07-22", "quarter": "Q2 2026", "actual": 9.11,
                 "estimate": 2.91, "surprise_pct": 213.1, "beat": True},
            ],
            "_eps_history_fetch_failed": False,
        }
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(tb, "YAHOO_INSIGHTS_DIR", Path(tmp)),
                patch.object(tb, "_insights_fetch_finnhub",
                             return_value=finnhub_payload),
                patch.object(tb, "_yahoo_quote_summary", return_value=None),
                patch.object(tb, "_fmp_price_target", return_value=None),
            ):
                result = tb.get_ticker_insights("GOOG", refresh=0)
        history = result["eps_history"]
        self.assertEqual([h["date"] for h in history],
                         ["2026-02-04", "2026-07-22"])
        self.assertEqual(history[0]["surprise_pct"], 6.8)
        self.assertTrue(history[0]["beat"])
        self.assertNotIn("comparison_untrusted", history[0])
        self.assertIsNone(history[1]["surprise_pct"])
        self.assertIsNone(history[1]["beat"])
        self.assertTrue(history[1]["comparison_untrusted"])
        self.assertEqual(history[1]["actual"], 9.11)

    def test_yahoo_chart_skips_rows_without_report_date(self):
        payload = self._yahoo_payload([
            {"date": "1Q2026", "actual": {"raw": 1.0}, "estimate": {"raw": 1.0}},
        ])
        with patch.object(tb, "_yahoo_quote_summary", return_value=payload):
            history, ok, _ = tb._yahoo_earnings_chart("AAPL")
        self.assertTrue(ok)
        self.assertEqual(history, [])

    def test_yahoo_chart_reports_unavailable_quote_summary(self):
        with patch.object(tb, "_yahoo_quote_summary", return_value=None):
            history, ok, err = tb._yahoo_earnings_chart("AAPL")
        self.assertEqual(history, [])
        self.assertFalse(ok)
        self.assertIsNotNone(err)


class FundAnalysisFinnhubRegressionTests(unittest.TestCase):
    GOOD_METRIC = {
        "peTTM": 20, "forwardPE": 18, "psTTM": 3, "evEbitdaTTM": 12,
        "revenueGrowthTTMYoy": 12, "epsGrowthTTMYoy": 15, "pfcfShareTTM": 20,
        "netProfitMarginTTM": 24.3, "totalDebtToEquityAnnual": 0.3,
        "netDebtToEBITDAAnnual": -0.2,
    }

    class _Response:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload
        def json(self):
            return self._payload

    def test_realistic_metrics_score_good_low_risk_and_stretched_valuation(self):
        good = tb._build_fund_analysis_from_metrics("TEST", self.GOOD_METRIC, "Test Corp")
        self.assertEqual(good["company"], "Test Corp")
        self.assertEqual(good["source"], "Finnhub")
        self.assertEqual(good["labels"]["overall"], "Good")
        self.assertEqual(good["labels"]["risk"], "Low")
        expensive = tb._build_fund_analysis_from_metrics("EXP", {
            **self.GOOD_METRIC, "peTTM": 60, "forwardPE": 60, "psTTM": 15,
            "evEbitdaTTM": 30,
        }, None)
        self.assertEqual(expensive["labels"]["valuation"], "Stretched")

    def test_percent_growth_is_converted_before_scoring(self):
        metric = {"revenueGrowthTTMYoy": 5, "pfcfShareTTM": 1, "netProfitMarginTTM": 24.3}
        result = tb._build_fund_analysis_from_metrics("TEST", metric, None)
        self.assertEqual(result["scores"]["fundamentals"], 71)

    def test_missing_inputs_are_neutral_and_do_not_crash(self):
        result = tb._build_fund_analysis_from_metrics("NU", {}, None)
        self.assertEqual(result["scores"], {
            "overall": 50, "fundamentals": 50, "valuation": 50,
            "risk": 50, "analyst": 55,
        })

    def test_endpoint_finnhub_payload_and_disk_cache(self):
        metric_response = self._Response(200, {"metric": self.GOOD_METRIC})
        profile_response = self._Response(200, {"name": "Test Corp"})
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(tb, "FUND_ANALYSIS_DIR", Path(tmp)),
                patch.dict("os.environ", {"FINNHUB_API_KEY": "test-secret-123"}),
                patch.object(tb.requests, "get", side_effect=[metric_response, profile_response]) as get,
            ):
                payload = tb.get_ticker_fund_analysis("AAPL", refresh=1)
                cached = tb.get_ticker_fund_analysis("AAPL", refresh=0)
        self.assertEqual(payload["source"], "Finnhub")
        self.assertFalse(payload["cached"])
        self.assertTrue(cached["cached"])
        self.assertEqual(get.call_count, 2)

    def test_endpoint_empty_metric_returns_404(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            tb, "FUND_ANALYSIS_DIR", Path(tmp)
        ), patch.dict("os.environ", {"FINNHUB_API_KEY": "test-secret-123"}), patch.object(
            tb.requests, "get", return_value=self._Response(200, {"metric": {}})
        ):
            with self.assertRaises(tb.HTTPException) as ctx:
                tb.get_ticker_fund_analysis("AAPL", refresh=1)
        self.assertEqual(ctx.exception.status_code, 404)

    def test_endpoint_upstream_failure_is_502_and_scrubs_key(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            tb, "FUND_ANALYSIS_DIR", Path(tmp)
        ), patch.dict("os.environ", {"FINNHUB_API_KEY": "test-secret-123"}), patch.object(
            tb.requests, "get", side_effect=RuntimeError("token=test-secret-123 connection failed")
        ):
            with self.assertRaises(tb.HTTPException) as ctx:
                tb.get_ticker_fund_analysis("AAPL", refresh=1)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn("test-secret-123", ctx.exception.detail)

    def test_endpoint_missing_key_returns_503(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            tb, "FUND_ANALYSIS_DIR", Path(tmp)
        ), patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(tb.HTTPException) as ctx:
                tb.get_ticker_fund_analysis("AAPL", refresh=1)
        self.assertEqual(ctx.exception.status_code, 503)

    def test_endpoint_network_calls_are_finnhub_only(self):
        calls = []
        def fake_get(url, params=None, timeout=None):
            calls.append(url)
            if url.endswith("/stock/metric"):
                return self._Response(200, {"metric": self.GOOD_METRIC})
            return self._Response(200, {"name": "Test"})
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            tb, "FUND_ANALYSIS_DIR", Path(tmp)
        ), patch.dict("os.environ", {"FINNHUB_API_KEY": "test-secret-123"}), patch.object(
            tb.requests, "get", side_effect=fake_get
        ):
            tb.get_ticker_fund_analysis("AAPL", refresh=1)
        self.assertEqual(len(calls), 2)
        self.assertTrue(all("finnhub.io" in url for url in calls))


class MassiveSplitAdjustmentRegressionTests(unittest.TestCase):
    """Massive aggs endpoint is requested with adjusted=true, but a live check
    against MNST (2026-08-13) showed it can still return a raw, split-unadjusted
    close series (single-bar 90.36 -> 45.53 halving, classic 2:1 split artifact).
    _massive_apply_unadjusted_splits() is the safety net: it only rewrites bars
    when the raw jump across a KNOWN split date actually matches the unadjusted
    ratio, so already-adjusted data (jump ~= 1.0) is left untouched."""

    @staticmethod
    def _frame(closes, start="2026-01-01"):
        index = pd.date_range(start, periods=len(closes), freq="D")
        closes = pd.Series(closes, index=index, dtype=float)
        return pd.DataFrame({
            "Open": closes, "High": closes + 1, "Low": closes - 1,
            "Close": closes, "Volume": [1000.0] * len(closes),
        }, index=index)

    def test_unadjusted_split_is_detected_and_corrected(self):
        # Bars 0-3 before the split (raw, unadjusted), 4-6 after (already at
        # post-split scale) -- mirrors the observed MNST 2:1 artifact.
        df = self._frame([90.0, 91.0, 92.0, 90.36, 45.53, 45.98, 46.645])
        split_date = df.index[4].strftime("%Y-%m-%d")
        splits = [{"execution_date": split_date, "split_from": 1, "split_to": 2}]
        with patch.object(tb, "_massive_splits", return_value=splits):
            adjusted = tb._massive_apply_unadjusted_splits(df.copy(), "MNST")
        # Pre-split bars must be halved to match the post-split scale.
        self.assertAlmostEqual(adjusted["Close"].iloc[0], 45.0)
        self.assertAlmostEqual(adjusted["Close"].iloc[3], 45.18)
        # Volume scales up by the inverse ratio.
        self.assertAlmostEqual(adjusted["Volume"].iloc[0], 2000.0)
        # Post-split bars (already correct scale) must be untouched.
        self.assertAlmostEqual(adjusted["Close"].iloc[4], 45.53)
        self.assertAlmostEqual(adjusted["Close"].iloc[6], 46.645)

    def test_already_adjusted_data_is_left_untouched(self):
        # No real jump across the split boundary -> Massive already adjusted
        # this series; applying the split again would corrupt it.
        df = self._frame([44.5, 44.8, 45.1, 45.2, 45.53, 45.98, 46.645])
        split_date = df.index[4].strftime("%Y-%m-%d")
        splits = [{"execution_date": split_date, "split_from": 1, "split_to": 2}]
        with patch.object(tb, "_massive_splits", return_value=splits):
            adjusted = tb._massive_apply_unadjusted_splits(df.copy(), "MNST")
        pd.testing.assert_frame_equal(adjusted, df)

    def test_no_splits_or_failed_lookup_returns_frame_unchanged(self):
        df = self._frame([10.0, 10.5, 11.0])
        with patch.object(tb, "_massive_splits", return_value=[]):
            self.assertTrue(df.equals(tb._massive_apply_unadjusted_splits(df.copy(), "AAPL")))
        with patch.object(tb, "_massive_splits", side_effect=RuntimeError("splits unavailable")):
            self.assertTrue(df.equals(tb._massive_apply_unadjusted_splits(df.copy(), "AAPL")))

    def test_daily_bars_calls_split_adjustment_on_success(self):
        rows = [
            {"o": 90.0, "h": 91.0, "l": 89.0, "c": 90.36, "t": 1735689600000},
            {"o": 45.5, "h": 46.0, "l": 45.0, "c": 45.53, "t": 1735776000000},
            {"o": 45.9, "h": 46.5, "l": 45.5, "c": 45.98, "t": 1735862400000},
        ]
        response = type("R", (), {
            "content": b"{}", "status_code": 200, "ok": True,
            "json": lambda self: {"status": "OK", "adjusted": True, "results": rows},
        })()
        with (
            patch.dict("os.environ", {"MASSIVE_API_KEY": "test-key"}),
            patch.object(tb, "_massive_bars_disabled", False),
            patch.object(tb.requests, "get", return_value=response),
            patch.object(tb, "_massive_apply_unadjusted_splits", side_effect=lambda df, t: df) as adj_call,
        ):
            result = tb._massive_daily_bars("MNST", "1y", "1d")
        self.assertIsNotNone(result)
        self.assertEqual(len(result), 3)
        adj_call.assert_called_once()


class CorporateActionsRegressionTests(unittest.TestCase):
    class _Response:
        def __init__(self, payload, status_code=200):
            self._payload = payload
            self.status_code = status_code
            self.ok = 200 <= status_code < 300

        def json(self):
            return self._payload

    def setUp(self):
        tb._massive_dividends_disabled = False
        tb._massive_splits_disabled = False

    def tearDown(self):
        tb._massive_dividends_disabled = False
        tb._massive_splits_disabled = False

    def test_successful_combined_payload_is_normalized_and_cached(self):
        dividends = [{
            "ex_dividend_date": "2026-06-01", "pay_date": "2026-06-20",
            "cash_amount": "0.25", "frequency": 4, "distribution_type": "CD",
        }, "poškodený riadok"]
        splits = [{
            "execution_date": "2025-01-15", "split_from": 1,
            "split_to": 2, "adjustment_type": "forward_split",
        }]
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(tb, "CORP_ACTIONS_DIR", Path(tmp)),
                patch.object(tb, "_massive_dividends", return_value=dividends) as dividend_call,
                patch.object(tb, "_massive_splits", return_value=splits) as split_call,
            ):
                payload = tb.get_ticker_corporate_actions("aapl", refresh=1)
                cached = tb.get_ticker_corporate_actions("AAPL", refresh=0)
        self.assertEqual(payload["source"], "Massive")
        self.assertEqual(payload["dividends"][0]["amount"], 0.25)
        self.assertEqual(payload["splits"][0]["ratio"], "1:2")
        self.assertEqual(len(payload["dividends"]), 1)
        self.assertTrue(cached["cached"])
        dividend_call.assert_called_once_with("AAPL")
        split_call.assert_called_once_with("AAPL", refresh=True)

    def test_massive_splits_hits_ram_and_disk_and_expires_empty_results_earlier(self):
        split = {"execution_date": "2025-01-15", "split_from": 1, "split_to": 2}
        now = 1_800_000_000
        with tempfile.TemporaryDirectory() as tmp, \
             patch.dict("os.environ", {"MASSIVE_API_KEY": "test-key"}), \
             patch.object(tb, "CACHE_DIR", Path(tmp)), \
             patch.object(tb, "_cache_mem", {}), \
             patch.object(tb.time, "time", side_effect=lambda: now), \
             patch.object(tb.requests, "get", side_effect=lambda *a, **kw: self._Response({
                 "results": [split] if kw["params"]["ticker"] == "AAPL" else []
             })) as fetch:
            self.assertEqual(tb._massive_splits("aapl"), [split])
            self.assertEqual(tb._massive_splits("AAPL"), [split])
            self.assertEqual(fetch.call_count, 1)
            tb._cache_mem.clear()
            self.assertEqual(tb._massive_splits("AAPL"), [split])
            self.assertEqual(fetch.call_count, 1)
            self.assertEqual(tb._massive_splits("NONE"), [])
            self.assertEqual(tb._massive_splits("NONE"), [])
            self.assertEqual(fetch.call_count, 2)
            now += 3601
            self.assertEqual(tb._massive_splits("NONE"), [])
            self.assertEqual(tb._massive_splits("AAPL"), [split])
            self.assertEqual(fetch.call_count, 3)

    def test_not_authorized_disables_both_endpoints_and_returns_error_payload(self):
        response = self._Response({"status": "NOT_AUTHORIZED"}, status_code=401)
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.dict("os.environ", {"MASSIVE_API_KEY": "test-key"}),
                patch.object(tb, "CORP_ACTIONS_DIR", Path(tmp)),
                patch.object(tb.requests, "get", return_value=response) as get_call,
            ):
                first = tb.get_ticker_corporate_actions("AAPL", refresh=1)
                second = tb.get_ticker_corporate_actions("AAPL", refresh=1)
        self.assertIn("error", first)
        self.assertIn("autorizovaný", first["error"])
        self.assertIn("error", second)
        self.assertTrue(tb._massive_dividends_disabled)
        self.assertTrue(tb._massive_splits_disabled)
        self.assertEqual(get_call.call_count, 2)  # prvý pokus raz pre každý endpoint

    def test_missing_api_key_returns_error_without_network_call(self):
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.dict("os.environ", {"MASSIVE_API_KEY": ""}),
                patch.object(tb, "CORP_ACTIONS_DIR", Path(tmp)),
                patch.object(tb.requests, "get") as get_call,
            ):
                payload = tb.get_ticker_corporate_actions("MSFT", refresh=1)
        self.assertIn("error", payload)
        self.assertIn("MASSIVE_API_KEY", payload["error"])
        get_call.assert_not_called()

    def test_malformed_success_response_is_fail_soft(self):
        response = self._Response({"results": {"unexpected": "object"}})
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.dict("os.environ", {"MASSIVE_API_KEY": "test-key"}),
                patch.object(tb, "CORP_ACTIONS_DIR", Path(tmp)),
                patch.object(tb.requests, "get", return_value=response),
            ):
                payload = tb.get_ticker_corporate_actions("AAPL", refresh=1)
        self.assertIn("error", payload)
        self.assertIn("neočakávaný tvar", payload["error"])

    def test_one_available_endpoint_returns_partial_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(tb, "CORP_ACTIONS_DIR", Path(tmp)),
                patch.object(tb, "_massive_dividends", return_value=[]),
                patch.object(tb, "_massive_splits", side_effect=RuntimeError("splits unavailable")),
            ):
                payload = tb.get_ticker_corporate_actions("AAPL", refresh=1)
        self.assertNotIn("error", payload)
        self.assertEqual(payload["dividends"], [])
        self.assertEqual(payload["splits"], [])
        self.assertEqual(payload["warnings"], ["splits unavailable"])


class EarningsSymbolCacheRegressionTests(unittest.TestCase):
    def test_positive_and_negative_results_are_cached(self):
        calls = []
        def fake_uncached(sym):
            calls.append(sym)
            return "2026-08-01" if sym == "AAPL" else None

        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(tb, "EARNINGS_SYMBOL_DIR", Path(tmp)),
                patch.object(tb, "_earnings_next_date_uncached", fake_uncached),
            ):
                # pozitívny prípad: druhé volanie musí prísť z cache
                self.assertEqual(tb._earnings_next_date("AAPL"), "2026-08-01")
                self.assertEqual(tb._earnings_next_date("AAPL"), "2026-08-01")
                # negatívny prípad: "nenájdené" sa tiež cachuje, nespúšťa reťazec znova
                self.assertIsNone(tb._earnings_next_date("ZZZZ"))
                self.assertIsNone(tb._earnings_next_date("ZZZZ"))
        self.assertEqual(calls, ["AAPL", "ZZZZ"])

    def test_path_traversal_symbol_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(tb, "EARNINGS_SYMBOL_DIR", Path(tmp)):
                with self.assertRaises(HTTPException) as caught:
                    tb._earnings_next_date("../../etc/passwd")
        self.assertEqual(caught.exception.status_code, 400)

    def test_refresh_bypasses_cache(self):
        calls = []
        def fake_uncached(sym):
            calls.append(sym)
            return "2026-08-01"
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(tb, "EARNINGS_SYMBOL_DIR", Path(tmp)),
                patch.object(tb, "_earnings_next_date_uncached", fake_uncached),
            ):
                tb._earnings_next_date("AAPL")
                tb._earnings_next_date("AAPL", refresh=1)
        self.assertEqual(calls, ["AAPL", "AAPL"])


class ApiCallStatsRegressionTests(unittest.TestCase):
    def test_log_and_read_usage(self):
        with tempfile.TemporaryDirectory() as tmp:
            stats_file = Path(tmp) / "api_call_stats.json"
            with patch.object(tb, "API_CALL_STATS_FILE", stats_file):
                tb._api_stats_mem.clear()
                tb._log_ext_api_call("fmp", "income-statement")
                tb._log_ext_api_call("fmp", "income-statement")
                result = tb.get_api_usage(days=1)
        self.assertEqual(result["provider_totals"], {"fmp": 2})

    def test_instrumented_get_detects_provider(self):
        seen = []
        with (
            patch.object(tb, "_log_ext_api_call", lambda p, e: seen.append((p, e))),
            patch.object(tb, "_orig_requests_get", lambda url, *a, **kw: "resp"),
        ):
            tb._instrumented_requests_get(
                "https://api.massive.com/v2/aggs/ticker/AAPL/range/1/day/a/b")
            tb._instrumented_requests_get("http://localhost:8765/instruments")
            tb._instrumented_requests_get(
                "https://financialmodelingprep.com/api/v3/income-statement/AAPL")
        self.assertEqual(seen, [
            ("massive", "v2/aggs/ticker"),
            ("fmp", "income-statement"),
        ])


class SignalRepresentationComparisonRegressionTests(unittest.TestCase):
    @staticmethod
    def _ohlc(rows=140):
        index = pd.bdate_range("2025-01-02", periods=rows)
        close = [100 + i * 0.12 + ((i % 11) - 5) * 0.35 for i in range(rows)]
        return pd.DataFrame({
            "Open": [value - 0.25 for value in close],
            "High": [value + 1.0 for value in close],
            "Low": [value - 1.0 for value in close],
            "Close": close,
            "Volume": [1000 + (i % 7) * 30 for i in range(rows)],
        }, index=index)

    def test_heikin_ashi_is_causal(self):
        original = self._ohlc(100)
        changed = original.copy()
        changed.iloc[70:, changed.columns.get_loc("Close")] *= 1.8
        changed.iloc[70:, changed.columns.get_loc("High")] *= 1.8
        changed.iloc[70:, changed.columns.get_loc("Low")] *= 1.8
        changed.iloc[70:, changed.columns.get_loc("Open")] *= 1.8

        pd.testing.assert_frame_equal(
            tb.heikin_ashi(original).iloc[:70],
            tb.heikin_ashi(changed).iloc[:70],
        )

    def test_pricing_layer_ignores_synthetic_signal_price(self):
        prices = self._ohlc(3)
        prices.loc[:, "Close"] = [100.0, 105.0, 120.0]
        episode = {
            "date": str(prices.index[0].date()),
            "score": 3,
            "tier": "buy",
            "trend": "up",
            "close": 9999.0,
        }

        result = tb._price_signal_episodes([episode], prices, horizon=2)

        self.assertEqual(result["signals"][0]["entry_price"], 100.0)
        self.assertEqual(result["signals"][0]["exit_price"], 120.0)
        self.assertEqual(result["signals"][0]["return_pct"], 20.0)

    def test_contiguous_signal_days_are_one_episode(self):
        index = pd.bdate_range("2026-01-05", periods=6)
        frame = pd.DataFrame({
            "Close": [10, 11, 12, 13, 14, 15],
            "qualifies": [True, True, False, True, True, False],
        }, index=index)

        def fake_score(row, _zscore):
            qualifies = bool(row["qualifies"])
            # signal_qualifies() od 2026-07-26 žiada aj podmienku prepredanosti
            # (C2 alebo C4) — test overuje deduplikáciu epizód, nie kvalifikáciu.
            return (2 if qualifies else 1), {
                "trend": "up", "zscore_dip": qualifies, "rsi_pullback": False,
            }

        with patch.object(tb, "score_signal_day", side_effect=fake_score):
            episodes = tb._signal_episode_rows(frame, warmup=0)

        self.assertEqual([row["date"] for row in episodes], [
            str(index[0].date()),
            str(index[3].date()),
        ])

    def test_classic_branch_matches_shared_scoring_rule(self):
        classic = tb.add_indicators(self._ohlc())
        zscores = tb.rolling_zscore(classic["Close"])
        expected = []
        active = False
        for position in range(tb.SIGNAL_REPRESENTATION_WARMUP, len(classic)):
            score, details = tb.score_signal_day(classic.iloc[position], float(zscores.iloc[position]))
            qualifies = score >= 2
            if qualifies and not active:
                expected.append({
                    "date": str(classic.index[position].date()),
                    "score": score,
                    "tier": tb.signal_tier(score, details["trend"]),
                    "trend": details["trend"],
                })
            active = qualifies

        self.assertEqual(tb._signal_episode_rows(classic), expected)


class Ema200ConsistencyRegressionTests(unittest.TestCase):
    """EMA200 musí dať rovnaké číslo v Grafoch, Analytike aj scanneri.

    Pozorované na MSFT: scanner 481.87 (52 týždňov), Analytika 432 (104),
    graf 393 (orezaný na viditeľné sviečky) — tri hodnoty z tých istých dát.
    Príčina: ewm(span=200, adjust=False) bez min_periods vráti číslo aj z 52
    sviečok, a keďže sa priemer nasadzuje prvou hodnotou, výsledok závisí od
    toho, kde séria začína.
    """

    def _closes(self, n):
        import numpy as np
        rng = np.random.default_rng(11)
        steps = rng.normal(0.004, 0.03, n)
        return pd.Series(100 * np.cumprod(1 + steps),
                         index=pd.date_range("2010-01-08", periods=n, freq="W"))

    def test_ema200_is_empty_until_two_hundred_periods(self):
        closes = self._closes(260)
        ema = tb.calc_ema(closes, 200)
        self.assertTrue(ema.iloc[:199].isna().all(), "pred 200 periódami nesmie byť hodnota")
        self.assertFalse(pd.isna(ema.iloc[199]), "presne pri 200 už hodnota byť má")

    def test_short_history_no_longer_produces_a_number_that_tracks_price(self):
        """Jadro MSFT chyby: z 52 sviečok vyšla "EMA200" prakticky rovná cene."""
        short = self._closes(52)
        legacy = short.ewm(span=200, adjust=False).mean().iloc[-1]
        # Stará cesta dala číslo do pár percent od ceny — a tvárila sa ako EMA200.
        self.assertLess(abs(legacy - short.iloc[-1]) / short.iloc[-1], 0.25)
        self.assertTrue(pd.isna(tb.calc_ema(short, 200).iloc[-1]))

    def test_same_series_gives_same_ema_regardless_of_visible_window(self):
        """Orezanie na viditeľné sviečky sa smie diať až PO výpočte."""
        closes = self._closes(600)
        full = tb.calc_ema(closes, 200)
        visible_90 = full.iloc[-90:]
        visible_260 = full.iloc[-260:]
        self.assertAlmostEqual(visible_90.iloc[-1], visible_260.iloc[-1], places=9)
        self.assertAlmostEqual(visible_90.iloc[-1], full.iloc[-1], places=9)

    def test_truncating_before_the_calculation_is_what_broke_it(self):
        """Kontrolný test: počítať z orezanej série dá INÉ číslo — preto poradie."""
        closes = self._closes(600)
        correct = tb.calc_ema(closes, 200).iloc[-1]
        truncated_first = tb.calc_ema(closes.iloc[-260:], 200).iloc[-1]
        self.assertNotAlmostEqual(correct, truncated_first, places=2)

    def test_scanner_window_must_be_long_enough_to_match_the_charts(self):
        """Prečo scanner seeduje "max" a nie "5y".

        Grafy počítajú z celej eToro cache. Aby scanner dal to isté číslo,
        musí byť rovnako skonvergovaný — pri 5 rokoch (260 týždňov) drží
        úvodná sviečka 7.4 % váhy, takže sa čísla rozídu aj keď sú dáta
        rovnaké. Pri ~520 týždňoch (10 rokov) je to 0.5 %.
        """
        closes = self._closes(1000)
        reference = tb.calc_ema(closes, 200).iloc[-1]
        five_years = tb.calc_ema(closes.iloc[-260:], 200).iloc[-1]
        ten_years = tb.calc_ema(closes.iloc[-520:], 200).iloc[-1]

        drift_5y = abs(five_years - reference) / reference
        drift_10y = abs(ten_years - reference) / reference
        self.assertLess(drift_10y, 0.01, "10r okno musí sedieť s plnou históriou do 1 %")
        self.assertLess(drift_10y, drift_5y, "dlhšie okno musí byť bližšie k referencii")

    def test_scanner_requests_a_window_matching_the_seed(self):
        """Seed "max" je zbytočný, ak scan pýta kratšiu periódu — orezalo by sa."""
        seed_days = tb._MASSIVE_PERIOD_DAYS.get(tb.SCANNER_DAILY_SEED_PERIOD)
        self.assertIsNotNone(seed_days)
        self.assertGreaterEqual(seed_days / 7, 500, "seed musí pokryť aspoň ~500 týždňov")

    def test_scan_prefers_the_broker_feed_so_it_matches_the_chart(self):
        """Zmerané na NFLX: yfinance 77.44 vs eToro 83.72 na ROVNAKOM okne."""
        import numpy as np
        rows = [{"time": int(ts.timestamp()), "open": 100.0, "high": 101.0,
                 "low": 99.0, "close": 100.0, "volume": 1000.0}
                for ts in pd.date_range("2016-01-08", periods=260, freq="W")]

        with (
            patch.object(tb, "_etoro_display_candles", return_value=rows) as broker,
            patch.object(tb, "_scanner_download_cached") as yfinance,
        ):
            result = tb._scan_ema200_distance("NFLX")
        self.assertEqual(result["source"], "etoro")
        broker.assert_called_once()
        yfinance.assert_not_called()

    def test_scan_falls_back_and_labels_tickers_missing_from_etoro(self):
        import numpy as np
        idx = pd.date_range("2016-01-08", periods=260, freq="W")
        frame = pd.DataFrame({
            "Open": np.full(260, 100.0), "High": np.full(260, 101.0),
            "Low": np.full(260, 99.0), "Close": np.full(260, 100.0),
            "Volume": np.full(260, 1000.0),
        }, index=idx)

        with (
            patch.object(tb, "_etoro_display_candles", return_value=None),
            patch.object(tb, "_scanner_download_cached", return_value=frame),
        ):
            result = tb._scan_ema200_distance("SOMEDIP")
        self.assertEqual(result["source"], "yfinance")
        self.assertIsNone(result["error"])

    def test_add_indicators_uses_the_guarded_ema(self):
        import numpy as np
        closes = self._closes(120)
        frame = pd.DataFrame({
            "Open": closes * 0.99, "High": closes * 1.02,
            "Low": closes * 0.98, "Close": closes,
            "Volume": np.full(len(closes), 1_000_000.0),
        })
        enriched = tb.add_indicators(frame)
        self.assertTrue(enriched["ema200"].isna().all(), "120 sviečok na EMA200 nestačí")
        self.assertFalse(pd.isna(enriched["ema50"].iloc[-1]), "EMA50 na 120 sviečkach byť má")


class ChartPayloadJsonRegressionTests(unittest.TestCase):
    """/api/chart nesmie vrátiť NaN — Starlette serializuje s allow_nan=False.

    Keď indikátory dostali min_periods, backtest začal vracať NaN predikcie,
    serializácia spadla a Analytika hlásila "JSON.parse: unexpected character
    at line 1 column 1", lebo namiesto JSON prišla 500 stránka.
    """

    def _frame(self, n, freq):
        import numpy as np
        rng = np.random.default_rng(1)
        close = 100 * np.cumprod(1 + rng.normal(0.001, 0.02, n))
        return pd.DataFrame({
            "Open": close * 0.99, "High": close * 1.02, "Low": close * 0.98,
            "Close": close, "Volume": np.full(n, 1_500_000.0),
        }, index=pd.date_range("2015-01-05", periods=n, freq=freq))

    def _run(self, weeks):
        def download(_t, _p, interval, **_kw):
            return self._frame(weeks, "W") if interval == "1wk" else self._frame(weeks * 5, "B")

        def broker(_sym, interval, count, account="1", refresh=1):
            frame = self._frame(weeks, "W") if interval == "1wk" else self._frame(weeks * 5, "B")
            return [{"time": int(ts.timestamp()), "open": r.Open, "high": r.High,
                     "low": r.Low, "close": r.Close, "volume": r.Volume}
                    for ts, r in frame.iterrows()][-count:]

        with (
            patch.object(tb, "_yf_download_cached", side_effect=download),
            patch.object(tb, "_etoro_display_candles", side_effect=broker),
        ):
            return tb.get_chart(ticker="AMD", period="2y", detail="basic")

    def test_payload_is_strict_json_even_before_ema200_warms_up(self):
        # 120 týždňov = EMA200 ešte neexistuje, 300 = existuje. Oba musia prejsť.
        for weeks in (120, 300):
            with self.subTest(weeks=weeks):
                payload = self._run(weeks)
                json.dumps(payload, allow_nan=False)

    def test_ema200_is_absent_below_warmup_and_present_above(self):
        short = (self._run(120).get("indicators") or {}).get("ema200") or []
        long = (self._run(300).get("indicators") or {}).get("ema200") or []
        self.assertEqual(len(short), 0, "EMA200 nesmie vzniknúť zo 120 týždňov")
        self.assertGreater(len(long), 0, "pri 300 týždňoch EMA200 chýbať nesmie")

    def test_json_safe_reports_and_neutralises_nan(self):
        payload = {"a": float("nan"), "b": [1.0, float("inf")], "c": {"d": 2.5}}
        cleaned = tb._json_safe(payload)
        self.assertIsNone(cleaned["a"])
        self.assertIsNone(cleaned["b"][1])
        self.assertEqual(cleaned["c"]["d"], 2.5)
        json.dumps(cleaned, allow_nan=False)


class ConsensusStripRegressionTests(unittest.TestCase):
    def test_hover_popup_names_every_row_and_is_wired_in_both_tabs(self):
        root = Path(__file__).parent / "frontend" / "js"
        core = (root / "core.js").read_text(encoding="utf-8")
        for name in ("RSI (${p.rsi_period})", "Stochastic (${p.stoch_period}, ${p.stoch_smooth})", "MACD (${p.macd_fast}", "Ichimoku (${p.ichi_tenkan}"):
            self.assertIn(name, core)
        self.assertIn("function attachConsensusTooltip(", core)
        self.assertIn("escHtml(name)", core)
        self.assertIn("attachConsensusTooltip(", (root / "charts.js").read_text(encoding="utf-8"))
        self.assertIn("attachConsensusTooltip(", (root / "predictive.js").read_text(encoding="utf-8"))

    @staticmethod
    def frame(close):
        import numpy as np
        close = np.asarray(close, dtype=float)
        return pd.DataFrame({"Open": close, "High": close + 1,
                             "Low": close - 1, "Close": close,
                             "Volume": np.full(len(close), 1000.0)},
                            index=pd.bdate_range("2023-01-02", periods=len(close)))

    def test_stochastic_warmup_and_flat_range(self):
        import numpy as np
        frame = self.frame(np.arange(30) + 100)
        stoch = tb.calc_stoch(frame)
        self.assertTrue(stoch.iloc[:15].isna().all())
        self.assertTrue(stoch.iloc[15:].between(0, 100).all())
        flat = self.frame(np.full(40, 100.0))
        flat["High"] = flat["Low"] = flat["Close"]
        self.assertTrue(tb.calc_stoch(flat).isna().all())
        self.assertTrue(pd.isna(tb.calc_consensus_states(flat).cs_stoch.iloc[-1]))
        self.assertTrue(pd.isna(tb.calc_consensus_states(flat).cs_rsi.iloc[-1]))

    def test_strong_trends_drive_all_states(self):
        import numpy as np
        trend={**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_mode":"trend"}
        up = tb.calc_consensus_states(self.frame(np.arange(180) + 100),trend).iloc[-1]
        down = tb.calc_consensus_states(self.frame(300 - np.arange(180)),trend).iloc[-1]
        self.assertEqual(up.tolist(), [1.0, 1.0, 1.0, 1.0])
        self.assertEqual(down.tolist(), [-1.0, -1.0, -1.0, -1.0])

    def test_inside_cloud_and_zero_macd_are_neutral(self):
        import numpy as np
        frame = self.frame(np.full(100, 100.0))
        state = tb.calc_consensus_states(frame).iloc[-1]
        self.assertEqual(state.cs_ichi, 0)
        self.assertEqual(state.cs_macd, 0)

    def test_prefix_invariance_for_each_state(self):
        import numpy as np
        rng = np.random.default_rng(20261010)
        frame = self.frame(100 + np.cumsum(rng.normal(0, 1.5, 260)))
        full = tb.calc_consensus_states(frame)
        for t in (80, 129, 199, 259):
            prefix = tb.calc_consensus_states(frame.iloc[:t + 1]).iloc[-1]
            for key in full.columns:
                a, b = prefix[key], full.iloc[t][key]
                self.assertTrue((pd.isna(a) and pd.isna(b)) or a == b, f"{key} at {t}")

    def test_serialization_emits_null_not_nan(self):
        import numpy as np
        states = tb.calc_consensus_states(self.frame(np.arange(60) + 100))
        payload = tb._consensus_state_payload(states)
        json.dumps(payload, allow_nan=False)
        self.assertTrue(all(payload[0][key] is None for key in states.columns))

    def test_nested_chart_consensus_series_are_trimmed(self):
        indicators={"consensus": {"rsi":[{"time":1,"value":1},{"time":2,"value":-1}], "ichi":[{"time":1,"value":0}]}}
        trimmed=tb._trim_indicators_to_candles(indicators,[{"time":2}])
        self.assertEqual(trimmed["consensus"]["rsi"],[{"time":2,"value":-1}])
        self.assertEqual(trimmed["consensus"]["ichi"],[])

    def test_ohlcv_attaches_ordinary_candle_states_and_trims_after_warmup(self):
        import numpy as np
        frame=self.frame(100 + np.cumsum(np.random.default_rng(19).normal(0,1,90)))
        raw={"candles":[{"candles":[{"fromDate":str(ts),"open":row.Open,"high":row.High,
              "low":row.Low,"close":row.Close,"volume":row.Volume} for ts,row in frame.iterrows()]}]}
        with patch.object(tb,"cache_read",return_value=raw), patch.object(tb,"detect_patterns",return_value=[]):
            normal=tb.get_ohlcv(symbol="CSTEST",period="auto",interval="1d",indicators="consensus",ha=0,account="1",refresh=0,limit=10,before="")
            ha=tb.get_ohlcv(symbol="CSTEST",period="auto",interval="1d",indicators="consensus",ha=1,account="1",refresh=0,limit=10,before="")
        self.assertEqual(len(normal["data"]),10)
        for point in normal["data"]:
            self.assertEqual(set(k for k in point if k.startswith("cs_")),{"cs_rsi","cs_stoch","cs_macd","cs_ichi"})
            self.assertTrue(all(value is None or value in (-1,0,1) for key,value in point.items() if key.startswith("cs_")))
        self.assertEqual(normal["consensus_params"],tb.CONSENSUS_SETTINGS_DEFAULTS)
        self.assertEqual({k:normal["data"][-1][k] for k in normal["data"][-1] if k.startswith("cs_")},
                         {k:ha["data"][-1][k] for k in ha["data"][-1] if k.startswith("cs_")})
        json.dumps(normal,allow_nan=False)

    def test_frontend_wires_consensus_summary_and_panel_key(self):
        root = Path(__file__).parent
        charts = (root / "frontend/js/charts.js").read_text(encoding="utf-8")
        core = (root / "frontend/js/core.js").read_text(encoding="utf-8")
        self.assertRegex(charts, r"PANEL_VIEW_KEYS\s*=\s*\[[^]]*['\"]consensus['\"]")
        self.assertRegex(core, r"function\s+consensusSummary\s*\(")


class IppRegressionTests(unittest.TestCase):
    @staticmethod
    def frame(close=None, n=90):
        import numpy as np
        close = np.asarray(close if close is not None else np.arange(n) + 100, dtype=float)
        return pd.DataFrame({"Open": close, "High": close + 0.1,
                             "Low": close - 0.1, "Close": close,
                             "Volume": np.full(len(close), 1000.0)},
                            index=pd.bdate_range("2024-01-01", periods=len(close)))

    def test_persistent_moves_are_symmetric_and_bounded(self):
        for direction in (1, -1):
            frame = self.frame()
            if direction < 0:
                frame = self.frame(300 - frame.Close.to_numpy())
            result = tb.calc_ipp(frame)
            self.assertAlmostEqual(result.ipp.iloc[-1], direction * 100)
            self.assertEqual(result.ipp_events.iloc[-1], 20)
            self.assertEqual(result.ipp_pending.iloc[-1], 3)
            self.assertEqual(result.ipp_retention.iloc[-1], 1)
            self.assertTrue(result.ipp.dropna().between(-100, 100).all())

    def test_hand_calculated_retention_and_three_bar_maturity(self):
        frame = self.frame([100, 100, 100, 100, 102, 101, 102, 100])
        result = tb.calc_ipp(frame, atr_period=2, lookback=1, min_events=1)
        self.assertTrue(pd.isna(result.ipp.iloc[6]))
        self.assertAlmostEqual(result.ipp.iloc[7], 50)
        self.assertAlmostEqual(result.ipp_retention.iloc[7], 0.5)

    def test_all_prefixes_match_full_history_without_future_leakage(self):
        import numpy as np
        rng = np.random.default_rng(42)
        frame = self.frame(100 + np.cumsum(rng.normal(0, 2, 90)))
        full = tb.calc_ipp(frame)
        for n in range(24, 90):
            short = tb.calc_ipp(frame.iloc[:n])
            pd.testing.assert_frame_equal(short, full.iloc[:n])

    def test_zero_missing_and_infinite_volume_do_not_produce_scores(self):
        for volume in (0, float("nan"), float("inf")):
            frame = self.frame()
            frame["Volume"] = volume
            result = tb.calc_ipp(frame)
            self.assertTrue(result.ipp.isna().all())
            self.assertEqual(result.ipp_status.iloc[-1], "volume_missing")

    def test_flat_and_short_history_are_explicit(self):
        flat = tb.calc_ipp(self.frame([100] * 90))
        self.assertEqual(flat.ipp_status.iloc[-1], "insufficient_events")
        self.assertTrue(flat.ipp.isna().all())
        self.assertTrue((tb.calc_ipp(self.frame(n=42)).ipp_status == "warming_up").all())

    def response(self, frame, ha=0, interval="1d", limit=0):
        raw = {"candles": [{"candles": [dict(fromDate=str(ts), open=row.Open,
               high=row.High, low=row.Low, close=row.Close, volume=row.Volume)
               for ts, row in frame.iterrows()]}]}
        with patch.object(tb, "cache_read", return_value=raw), \
             patch.object(tb, "detect_patterns", return_value=[]):
            return tb.get_ohlcv(symbol="IPPTEST", period="auto", interval=interval,
                               indicators="ipp", ha=ha, account="1", refresh=0,
                               limit=limit, before="")

    def test_endpoint_uses_real_prices_for_ha_and_full_history_before_trim(self):
        frame = self.frame()
        normal = self.response(frame)["data"]
        ha = self.response(frame, ha=1)["data"]
        self.assertEqual([r["ipp"] for r in normal], [r["ipp"] for r in ha])
        trimmed = self.response(frame, limit=10)["data"]
        self.assertEqual(trimmed, normal[-10:])

    def test_today_bar_cannot_mature_events_and_other_intervals_are_explicit(self):
        frame = self.frame()
        frame.index = pd.bdate_range(end=pd.Timestamp.now(tz="UTC").normalize().tz_localize(None), periods=90)
        # Include today even on a weekend, without modifying historical bars.
        frame.index = list(frame.index[:-1]) + [pd.Timestamp.now(tz="UTC").normalize().tz_localize(None)]
        result = self.response(frame)["data"]
        self.assertIsNone(result[-1]["ipp"])
        self.assertEqual(result[-1]["ipp_status"], "unconfirmed_bar")
        self.assertEqual(result[-2]["ipp"], 100)
        self.assertTrue(all(r["ipp_status"] == "daily_only" for r in self.response(frame, interval="1wk")["data"]))


class IndicatorWarmupRegressionTests(unittest.TestCase):
    """Žiadny indikátor nesmie vrátiť číslo skôr, než má dosť sviečok.

    EMA200 sa takto rozišla naprieč tromi pohľadmi (scanner 481.87, Analytika
    432, graf 393 pre ten istý ticker v ten istý deň). Rovnaká diera bola aj
    v ATR a MACD. Tento test je poistka pre celú triedu — nový indikátor bez
    min_periods tu spadne skôr, než sa dostane do UI.
    """

    def _frame(self, n):
        import numpy as np
        rng = np.random.default_rng(3)
        close = 100 * np.cumprod(1 + rng.normal(0.002, 0.02, n))
        idx = pd.date_range("2020-01-06", periods=n, freq="W")
        return pd.DataFrame({
            "Open": close * 0.995, "High": close * 1.03,
            "Low": close * 0.97, "Close": close,
            "Volume": np.full(n, 1_000_000.0),
        }, index=idx)

    # (stĺpec, koľko sviečok potrebuje) — hodnota MUSÍ chýbať tesne pod prahom
    WARMUP = [
        ("ema10", 10), ("ema20", 20), ("ema50", 50), ("ema200", 200),
        ("rsi", 14), ("atr", 14), ("adx", 14),
        ("macd", 26), ("macd_sig", 34),
        ("ichi_tenkan", 9), ("ichi_kijun", 26), ("stoch_k", 14),
    ]

    def test_every_indicator_stays_empty_below_its_warmup(self):
        enriched = tb.add_indicators(self._frame(260))
        for column, needed in self.WARMUP:
            with self.subTest(column=column):
                self.assertTrue(
                    pd.isna(enriched[column].iloc[needed - 2]),
                    f"{column} vrátil hodnotu skôr než po {needed} sviečkach")

    def test_every_indicator_is_available_once_warm(self):
        enriched = tb.add_indicators(self._frame(260))
        for column, _needed in self.WARMUP:
            with self.subTest(column=column):
                self.assertFalse(pd.isna(enriched[column].iloc[-1]),
                                 f"{column} chýba aj pri 260 sviečkach")

    def test_atr_and_macd_were_the_two_that_leaked(self):
        """Kontrolný test na konkrétnu opravu — nie na správanie ako celok."""
        short = self._frame(12)
        self.assertTrue(pd.isna(tb.calc_atr(short).iloc[-1]))
        macd_line, signal_line, _hist = tb.calc_macd(short["Close"])
        self.assertTrue(pd.isna(macd_line.iloc[-1]))
        self.assertTrue(pd.isna(signal_line.iloc[-1]))


class MlBaseRateRegressionTests(unittest.TestCase):
    """ML accuracy bez base rate pôsobí ako kvalita modelu, hoci ňou nie je."""

    def _frame(self, n=120, up_ratio=0.8):
        import numpy as np
        rng = np.random.default_rng(7)
        # up_ratio riadi, koľko sviečok rastie — base rate musí ísť za tým.
        steps = np.where(rng.random(n) < up_ratio, 1.0, -1.0) * 0.02
        close = 100 * np.cumprod(1 + steps)
        idx = pd.date_range("2020-01-05", periods=n, freq="W")
        frame = pd.DataFrame({
            "Open": close * 0.99, "High": close * 1.02,
            "Low": close * 0.98, "Close": close,
            "Volume": np.full(n, 1_000_000.0),
        }, index=idx)
        return tb.add_indicators(frame)

    def test_base_rate_tracks_the_share_of_rising_candles(self):
        mostly_up = tb.ml_base_rate(self._frame(up_ratio=0.8))
        mostly_down = tb.ml_base_rate(self._frame(up_ratio=0.2))
        self.assertIsNotNone(mostly_up)
        self.assertIsNotNone(mostly_down)
        self.assertGreater(mostly_up, 60)
        self.assertLess(mostly_down, 40)

    def test_short_history_returns_none_instead_of_a_misleading_number(self):
        self.assertIsNone(tb.ml_base_rate(self._frame(n=30)))

    def test_broken_input_is_fail_soft(self):
        self.assertIsNone(tb.ml_base_rate(None))
        self.assertIsNone(tb.ml_base_rate(pd.DataFrame()))


class LogEncodingRegressionTests(unittest.TestCase):
    """Slovenský log nesmie zhodiť funkciu na konzole bez UTF-8.

    Reálne pozorované na Windows (cp1252): print v except vetve vyhodil
    UnicodeEncodeError, ten prepísal pôvodnú NOT_AUTHORIZED chybu a navonok
    to vyzeralo ako problém s kódovaním, nie s autorizáciou.
    """

    def test_stdout_is_reconfigured_to_utf8(self):
        encoding = (getattr(sys.stdout, "encoding", "") or "").lower()
        self.assertIn(encoding.replace("-", ""), ("utf8", ""))

    def test_diacritics_survive_a_cp1252_stream(self):
        buffer = io.TextIOWrapper(io.BytesIO(), encoding="cp1252", errors="replace")
        try:
            buffer.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            self.skipTest("stream nepodporuje reconfigure")
        # "kľúč" je presne ten reťazec, ktorý padal (ľ = ľ)
        buffer.write("[massive] nie je pre tento API kľúč autorizovaný — vypínam")
        buffer.flush()

    def test_not_authorized_message_is_not_replaced_by_encoding_error(self):
        response = CorporateActionsRegressionTests._Response(
            {"status": "NOT_AUTHORIZED"}, status_code=401)
        tb._massive_dividends_disabled = False
        tb._massive_splits_disabled = False
        try:
            with tempfile.TemporaryDirectory() as tmp:
                with (
                    patch.dict("os.environ", {"MASSIVE_API_KEY": "test-key"}),
                    patch.object(tb, "CORP_ACTIONS_DIR", Path(tmp)),
                    patch.object(tb.requests, "get", return_value=response),
                ):
                    payload = tb.get_ticker_corporate_actions("AAPL", refresh=1)
            self.assertIn("autorizovaný", payload["error"])
            self.assertNotIn("UnicodeEncodeError", payload["error"])
        finally:
            tb._massive_dividends_disabled = False
            tb._massive_splits_disabled = False




class OhlcvBatchCacheKeyRegressionTests(unittest.TestCase):
    """Kľúč batch odpovede je protokol medzi backendom a charts.js.

    Pôvodne bol 'sym|period|interval|ha', takže dva panely s rovnakým symbolom
    a timeframe, ale rôznymi indikátormi, kolidovali: backend druhým výsledkom
    prepísal prvý a panel sa vykreslil s cudzími indikátormi.
    """

    def test_indicators_and_account_change_the_key(self):
        base = ("AAPL", "auto", "1d", 0, "ema,rsi", "1", 300, "")
        other_inds = ("AAPL", "auto", "1d", 0, "macd", "1", 300, "")
        other_acct = ("AAPL", "auto", "1d", 0, "ema,rsi", "2", 300, "")
        self.assertNotEqual(tb.ohlcv_batch_key(*base), tb.ohlcv_batch_key(*other_inds))
        self.assertNotEqual(tb.ohlcv_batch_key(*base), tb.ohlcv_batch_key(*other_acct))

    def test_indicator_order_does_not_change_the_key(self):
        self.assertEqual(
            tb.ohlcv_batch_key("AAPL", "auto", "1d", 0, "ema,rsi", "1", 300, ""),
            tb.ohlcv_batch_key("AAPL", "auto", "1d", 0, "rsi,ema", "1", 300, ""),
        )

    def test_python_and_javascript_agree(self):
        """Ak sa tieto dve implementácie rozídu, batch cache prestane trafovať
        a každý panel ticho spadne na fallback fetch — teda strata výkonu bez
        jedinej chybovej hlášky."""
        cases = [
            dict(symbol="AAPL", period="auto", interval="1d", ha=0,
                 indicators="ema,rsi", account="1", limit=300, before=""),
            dict(symbol="AAPL", period="auto", interval="1d", ha=0,
                 indicators="rsi,ema", account="1", limit=300, before=""),
            dict(symbol="AAPL", period="auto", interval="1d", ha=1,
                 indicators="", account="2", limit=0, before=""),
            dict(symbol="MSFT", period="6mo", interval="1wk", ha=0,
                 indicators="adx,bb,ema,ichimoku,macd,obv,rsi,stochrsi",
                 account="1", limit=300, before="2024-01-01"),
        ]
        expected = [
            tb.ohlcv_batch_key(c["symbol"], c["period"], c["interval"], c["ha"],
                               c["indicators"], c["account"], c["limit"], c["before"])
            for c in cases
        ]
        # Funkcia sa vyreže v Pythone a node dostane už hotový zdroj — inak by sa
        # JS regex musel escapovať cez Python aj shell a ticho by sa rozbil.
        charts_src = (Path(__file__).parent / "frontend" / "js" / "charts.js").read_text(
            encoding="utf-8"
        )
        match = re.search(r"^function ohlcvBatchKey\(.*?^\}", charts_src, re.S | re.M)
        self.assertIsNotNone(match, "ohlcvBatchKey() sa v charts.js nenašla")
        script = match.group(0) + (
            "\nprocess.stdout.write(JSON.stringify("
            "JSON.parse(process.argv[1]).map(ohlcvBatchKey)));"
        )
        completed = subprocess.run(
            ["node", "-e", script, json.dumps(cases)],
            check=True, capture_output=True, text=True,
        )
        self.assertEqual(json.loads(completed.stdout), expected)


class MlDriversRegressionTests(unittest.TestCase):
    """train_ml_model vracia 4-tuple. Predtým vracalo 3 — rozbalenie na volajúcej
    strane je tichý ValueError zachytený v except vetve, takže by sa ML len
    prestalo počítať a UI by ukázalo prázdne hodnoty bez chybovej hlášky."""

    @staticmethod
    def _frame(seed=3, n=200):
        import numpy as np
        rng = np.random.default_rng(seed)
        close = 100 * np.exp(np.cumsum(rng.normal(0.001, 0.03, n)))
        df = pd.DataFrame(
            {"Close": close, "Open": close * 0.99, "High": close * 1.02,
             "Low": close * 0.98, "Volume": rng.integers(1e5, 1e6, n)},
            index=pd.date_range("2021-01-01", periods=n, freq="W"),
        )
        for feat in tb.ML_FEATURES:
            df[feat] = rng.normal(0, 1, n)
        # Signál do rsi, aby model mal čo nájsť a importance nebola náhodná
        df["rsi"] = (df["Close"].shift(-1) > df["Close"]).astype(float)
        return df

    def test_returns_four_values_with_drivers(self):
        model, acc, bull, drivers = tb.train_ml_model(self._frame(), cache_key=None)
        self.assertIsNotNone(acc)
        self.assertTrue(drivers, "drivers nesmú byť prázdne pri úspešnom fite")
        top = drivers[0]
        self.assertEqual(set(top), {"feature", "importance", "zscore"})
        self.assertIn(top["feature"], tb.ML_FEATURES)
        self.assertEqual(top["feature"], "rsi", "najsilnejšia feature má byť tá so signálom")

    def test_short_frame_still_returns_four_values(self):
        result = tb.train_ml_model(self._frame(n=30), cache_key=None)
        self.assertEqual(len(result), 4)
        self.assertEqual(result[3], [])

    def test_legacy_two_tuple_cache_entry_does_not_crash(self):
        """Cache je in-memory, ale po deployi v nej môžu byť staré záznamy."""
        tb._MODEL_CACHE[("ml", "LEGACY")] = (55.0, 0.6)
        try:
            model, acc, bull, drivers = tb.train_ml_model(self._frame(), cache_key="LEGACY")
            self.assertEqual((acc, bull, drivers), (55.0, 0.6, []))
        finally:
            tb._MODEL_CACHE.pop(("ml", "LEGACY"), None)


class SuiteIntegrityRegressionTests(unittest.TestCase):
    """Každý napísaný test sa musí aj spustiť.

    `unittest.main()` pozbiera len to, čo je definované nad ním, a potom proces
    ukončí. Keď sa pod ten blok omylom dostane trieda, jej testy v súbore
    vyzerajú ako hotové pokrytie a pritom nikdy nebežia — presne to sa stalo so
    šiestimi testami (148 metód v súbore, 142 spustených). Tichá diera v teste
    je horšia než chýbajúci test, lebo vyzerá ako istota.
    """

    def test_no_test_class_is_defined_below_the_main_block(self):
        source = Path(__file__).read_text(encoding="utf-8")
        lines = source.splitlines()
        main_line = next((i for i, ln in enumerate(lines)
                          if ln.startswith('if __name__ == "__main__"')), None)
        self.assertIsNotNone(main_line, "__main__ blok sa nenašiel")
        below = [ln for ln in lines[main_line:] if ln.startswith("class ")]
        self.assertEqual(below, [], f"triedy pod __main__ blokom sa nikdy nespustia: {below}")

    def test_every_declared_test_method_is_collected(self):
        source = Path(__file__).read_text(encoding="utf-8")
        declared = len(re.findall(r"^    def test_", source, re.M))
        collected = sum(
            unittest.TestLoader().loadTestsFromTestCase(obj).countTestCases()
            for obj in list(globals().values())
            if isinstance(obj, type) and issubclass(obj, unittest.TestCase)
        )
        self.assertEqual(collected, declared,
                         f"v súbore je {declared} testov, ale pozbieraných {collected}")


# POZOR: tento blok MUSÍ zostať úplne na konci súboru. Python vykonáva modul
# zhora nadol, takže `unittest.main()` pozbiera len triedy definované NAD ním a
# potom proces ukončí — triedy pod ním sa nikdy ani nevytvoria. Presne to sa
# stalo: `OhlcvBatchCacheKeyRegressionTests` a `MlDriversRegressionTests` boli
# omylom pod týmto blokom a 6 testov nikdy nebežalo, hoci v súbore vyzerali ako
# hotové pokrytie (148 metód v súbore, 142 spustených).
class ReviewFindingsRegressionTests(unittest.TestCase):
    """Nálezy z revízie 2026-09-23 — každý test drží jednu konkrétnu dieru zavretú."""

    # ── Inbox: zlý graf držaného titulu mimo top-30 DIP ──────────────────────
    def _inbox(self, rows, holdings):
        with (patch.object(tb, "load_scanner_cache", return_value={"results": rows}),
              patch.object(tb, "enrich_scanner_payload", side_effect=lambda x: x),
              patch.object(tb, "_get_portfolio_holdings", return_value=holdings),
              patch.object(tb, "get_dca_candidates", return_value={"candidates": []}),
              patch.object(tb, "get_earnings_calendar_view", return_value={"items": []})):
            return tb.get_investor_inbox(refresh=1)

    @staticmethod
    def _row(ticker, dip, daily="OK"):
        return {"ticker": ticker, "dip_total": dip,
                "chart_health": {"daily": {"status": daily}, "weekly": {"status": "OK"}}}

    def test_broken_chart_on_held_title_outside_top30_reaches_inbox(self):
        # Produkcia má ~195 DIP riadkov; stará slučka nad top-30 držaný titul
        # bez DIP skóre nikdy nevidela.
        rows = [self._row(f"D{i:02d}", 120 - i) for i in range(60)] + [self._row("HELD", None, "Bad")]
        items = self._inbox(rows, {"HELD": {"pnl": -5, "amount": 100, "pnl_pct": -5}})["items"]
        held = [i for i in items if i["ticker"] == "HELD"]
        self.assertTrue(held, "držaný titul so zlým grafom chýba v Inboxe")
        self.assertIn("broken", held[0]["kinds"])

    def test_broken_needs_both_held_and_bad(self):
        rows = [self._row("OKHELD", None, "OK"), self._row("BADFREE", None, "Bad")]
        items = self._inbox(rows, {"OKHELD": {"pnl": 1, "amount": 100, "pnl_pct": 1}})["items"]
        broken = {i["ticker"] for i in items if "broken" in i.get("kinds", [])}
        self.assertEqual(broken, set())

    # ── Signal log: zlúčenie namiesto prepísania snímky ──────────────────────
    def test_merge_save_keeps_concurrent_updates(self):
        today = datetime.now(timezone.utc).date().isoformat()
        with tempfile.TemporaryDirectory() as tmp:
            log_path, arch = Path(tmp, "log.json"), Path(tmp, "arch.json")
            # Stav na disku: /api/chart medzitým doplnil kontext k A a pridal C.
            log_path.write_text(json.dumps({
                "A": {today: {"score": 3, "context": {"regime": "bull"}}},
                "C": {today: {"score": 2}},
            }), encoding="utf-8")
            with (patch.object(tb, "SIGNALS_LOG", log_path), patch.object(tb, "SIGNALS_ARCHIVE", arch)):
                # Scanner zapisuje svoju snímku zo ZAČIATKU scanu: A bez kontextu, nové B.
                tb._merge_save_signals_log({"A": {today: {"score": 3, "context": None}},
                                            "B": {today: {"score": 4}}})
                saved = json.loads(log_path.read_text(encoding="utf-8"))
        self.assertEqual(saved["A"][today]["context"], {"regime": "bull"}, "None zmazal existujúci kontext")
        self.assertIn("B", saved)
        self.assertIn("C", saved, "ticker, ktorého sa scan nedotkol, zmizol")

    def test_corrupt_signal_log_is_preserved_not_silently_dropped(self):
        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp, "predictive_signals_log.json")
            broken = '{"AAPL": {"2026-09-01": {"score": 3'   # useknutý zápis
            log_path.write_text(broken, encoding="utf-8")
            with patch.object(tb, "SIGNALS_LOG", log_path):
                self.assertEqual(tb.load_signals_log(), {})
            backups = list(Path(tmp).glob("predictive_signals_log.corrupt-*.json"))
            self.assertEqual(len(backups), 1)
            self.assertEqual(backups[0].read_text(encoding="utf-8"), broken)

    def test_user_state_files_are_written_atomically(self):
        # Priamy write_text by pri reštarte počas zápisu (OOM na Render) nechal
        # useknutý JSON; load by ticho vrátil prázdno a používateľ by prišiel
        # o prahy, DIP import alebo 90D históriu.
        src = Path(tb.__file__).read_text(encoding="utf-8")
        for name in ("SIGNALS_LOG", "SIGNALS_ARCHIVE", "WEIGHTS_LOG", "DASH_SETTINGS_FILE",
                     "SCANNER_CACHE_FILE", "DIP_SCORES_FILE"):
            with self.subTest(file=name):
                self.assertFalse(name + ".write_text(" in src,
                                 f"{name} sa zapisuje neatomicky cez write_text")

    # ── ⚙ uloženie musí zahodiť 24h cache Inboxu/Plánu ───────────────────────
    def test_saving_settings_clears_investor_view_cache(self):
        class FakeRequest:
            async def json(self):
                return {"dca_dip_min": 90}
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(tb, "DASH_SETTINGS_FILE", Path(tmp, "s.json")):
                tb._investor_cache_set("investor_inbox:2026-09-23", {"items": []})
                asyncio.run(tb.save_dash_settings(FakeRequest()))
                self.assertIsNone(tb._investor_cache_get("investor_inbox:2026-09-23", 86400))

    # ── BUILD: klik na Stav triedi podľa zmyslu, nie abecedy ─────────────────
    def test_readiness_rank_orders_ready_first(self):
        ranks = {"ready": 0, "wait": 1, "blocked": 2, "no_data": 3}
        positions = [{"symbol": s, "type": "Stock", "amount": 10} for s in "AB"]
        with (patch.object(tb, "get_portfolio", return_value={"positions": positions}),
              patch.object(tb, "_load_position_classes", return_value={}),
              patch.object(tb, "load_scanner_cache", return_value={"results": []})):
            rows = tb.get_build_candidates(account="1", refresh=0)["positions"]
        for row in rows:
            self.assertEqual(row["readiness_rank"], ranks[row["readiness"]])


class EndpointQueryDefaultRegressionTests(unittest.TestCase):
    """Endpoint volaný ako obyčajná funkcia dostane za vynechaný parameter objekt
    Query(0), nie 0 — a ten je PRAVDIVÝ. `if not refresh` potom ticho obíde
    cache. Takto plán volal eToro pri každom zostavení a Top pohyby fungovali
    len náhodou. Kontrola beží nad celým backendom, takže chytí aj budúce volania."""

    def test_internal_calls_pass_every_query_default(self):
        import ast
        tree = ast.parse(Path(tb.__file__).read_text(encoding="utf-8"))
        funcs = {n.name: n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
        query_params = {}
        for name, fn in funcs.items():
            args, defaults = fn.args.args, fn.args.defaults
            params = [a.arg for a, d in zip(args[len(args) - len(defaults):], defaults)
                      if isinstance(d, ast.Call) and getattr(d.func, "id", "") == "Query"]
            if params:
                query_params[name] = params
        problems = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in query_params:
                positional = [a.arg for a in funcs[node.func.id].args.args][:len(node.args)]
                passed = {k.arg for k in node.keywords} | set(positional)
                missing = [q for q in query_params[node.func.id] if q not in passed]
                if missing:
                    problems.append(f"riadok {node.lineno}: {node.func.id}() bez {', '.join(missing)}")
        self.assertEqual(problems, [], chr(10).join(problems))


class Ema200ScopeRegressionTests(unittest.TestCase):
    """EMA200 sken s rozsahom portfólio + ordery."""

    CACHE = {
        "1": {"orders": [
            {"symbol": "ordonly", "type": "Stock", "rate": 50.0},    # len order, mimo DIP
            {"symbol": "HELD", "type": "Stock", "rate": 90.0},
            {"symbol": "HELD", "type": "Stock", "rate": 85.0},
            {"symbol": "BTC", "type": "Crypto", "rate": 1.0},        # krypto sa nesleduje
        ]},
        "2": {"orders": [{"symbol": "ETF2", "type": "ETF", "rate": None}]},  # market bez ceny
    }

    def scan(self, scope):
        def fake_distance(ticker):
            return {"ticker": ticker, "close": 100.0, "ema200": 95.0, "dist_pct": 5.26, "weeks": 300}
        with (patch.dict(tb._positions_cache, self.CACHE, clear=True),
              patch.object(tb, "_get_portfolio_holdings", return_value={"HELD": {}, "held2": {}}),
              patch.object(tb, "scanner_universe_from_dip", return_value=(["DIP1", "HELD"], "DIP import", "dip_import")),
              patch.object(tb, "_scan_ema200_distance", side_effect=fake_distance),
              patch.object(tb, "_dash_settings", return_value=tb.DASH_SETTINGS_DEFAULTS),
              tempfile.TemporaryDirectory() as tmp,
              patch.object(tb, "EMA200_SCAN_FILES",
                           {sc: Path(tmp) / f"ema200_scan_{sc}.json" for sc in tb.EMA200_SCAN_SCOPES})):
            # The route now stores its result; keep test data out of the real data dir.
            return tb.scanner_ema200_scan(threshold=None, scope=scope)

    def test_order_rates_from_cache_only_stock_etf(self):
        with patch.dict(tb._positions_cache, self.CACHE, clear=True):
            rates = tb._portfolio_order_rates()
        self.assertEqual(rates, {"ORDONLY": [50.0], "HELD": [85.0, 90.0], "ETF2": []})

    def test_portfolio_scope_scans_held_and_order_titles_only(self):
        data = self.scan("portfolio")
        # Titul len s orderom musí byť v skene, aj keď nie je v DIP univerze —
        # preto je to rozsah na serveri, nie filter hotového výsledku.
        self.assertEqual(sorted(r["ticker"] for r in data["results"]), ["ETF2", "HELD", "HELD2", "ORDONLY"])
        self.assertEqual(data["scope"], "portfolio")
        self.assertEqual(data["universe"], "portfolio")
        rows = {r["ticker"]: r for r in data["results"]}
        self.assertTrue(rows["HELD"]["held"])
        self.assertEqual(rows["HELD"]["order_rates"], [85.0, 90.0])
        self.assertFalse(rows["ORDONLY"]["held"])
        self.assertNotIn("BTC", rows)

    def test_all_scope_keeps_dip_universe_and_adds_flags(self):
        data = self.scan("all")
        self.assertEqual([r["ticker"] for r in data["results"]], ["DIP1", "HELD"])
        rows = {r["ticker"]: r for r in data["results"]}
        self.assertFalse(rows["DIP1"]["held"])
        self.assertEqual(rows["HELD"]["order_rates"], [85.0, 90.0])

    def test_unknown_scope_rejected(self):
        with self.assertRaises(HTTPException) as ctx:
            self.scan("everything")
        self.assertEqual(ctx.exception.status_code, 400)


class Ema200ServerSnapshotRegressionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        patcher = patch.object(tb, "EMA200_SCAN_FILES", {
            scope: root / f"ema200_scan_{scope}.json" for scope in tb.EMA200_SCAN_SCOPES
        })
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_latest_without_file_is_available_false(self):
        self.assertEqual(tb.scanner_ema200_scan_latest("all"), {"available": False})

    def test_manual_scan_round_trips_each_scope_through_latest(self):
        def fake_distance(ticker):
            return {"ticker": ticker, "close": 100.0, "ema200": 95.0, "dist_pct": 5.26,
                    "weeks": 300, "source": "etoro"}
        with (patch.object(tb, "_get_portfolio_holdings", return_value={"HELD": {}}),
              patch.object(tb, "_portfolio_order_rates", return_value={}),
              patch.object(tb, "scanner_universe_from_dip", return_value=( ["DIP"], "DIP import", "dip_import")),
              patch.object(tb, "_scan_ema200_distance", side_effect=fake_distance),
              patch.object(tb, "_dash_settings", return_value=tb.DASH_SETTINGS_DEFAULTS)):
            for scope in tb.EMA200_SCAN_SCOPES:
                result = tb.scanner_ema200_scan(threshold=None, scope=scope)
                stored = tb.scanner_ema200_scan_latest(scope)
                self.assertEqual(result, stored)
                self.assertEqual(stored["scope"], scope)
                self.assertEqual(stored["trigger"], "manual")
                self.assertEqual(stored["threshold"], stored["threshold_pct"])
                json.dumps(stored, allow_nan=False)

    def test_automatic_hook_runs_scopes_in_order_only_after_automatic_success(self):
        with patch.object(tb, "_run_automatic_ema200_scans") as run:
            tb._after_nasdaq_scanner("manual", succeeded=True)
            tb._after_nasdaq_scanner("automatic", succeeded=False)
            run.assert_not_called()
        seen = []
        def compute(scope, threshold, *, trigger):
            seen.append((scope, trigger))
            return {}
        with patch.object(tb, "_compute_ema200_scan", side_effect=compute), patch.object(tb.gc, "collect"):
            tb._after_nasdaq_scanner("automatic", succeeded=True)
        self.assertEqual(seen, [("portfolio", "automatic"), ("all", "automatic")])

    def test_ema_failure_preserves_last_good_results_and_records_status(self):
        good = {"scope": "all", "generated_at": "2026-10-01T00:00:00+00:00",
                "results": [{"ticker": "AAPL"}], "trigger": "automatic", "threshold": 5.0}
        tb._atomic_write_json(tb.EMA200_SCAN_FILES["all"], good)
        with patch.object(tb, "_compute_ema200_scan", side_effect=RuntimeError("upstream failed")), \
             patch.object(tb.gc, "collect"):
            tb._run_automatic_ema200_scans()
        stored = tb.scanner_ema200_scan_latest("all")
        self.assertEqual(stored["results"], good["results"])
        self.assertFalse(stored["status"]["ok"])
        self.assertEqual(stored["generated_at"], good["generated_at"])

    def test_universe_label_distinguishes_finviz_elite_and_xlsx(self):
        for source, expected in (("finviz_elite", "DIP Finviz Elite"), ("xlsx", "DIP import")):
            with (patch.object(tb, "load_dip_scores", return_value={"AAPL": {}, "_meta": {"source": source}}),
                  patch.object(tb, "_get_portfolio_holdings", return_value={})):
                self.assertEqual(tb.scanner_universe_from_dip()[1], expected)


class ReviewSeptemberRegressionTests(unittest.TestCase):
    """Nálezy z externej revízie (watchlist XSS, eToro search bez tokenu)."""

    def test_watchlist_rejects_symbols_that_break_inline_handlers(self):
        items = [
            {"symbol": "aapl", "name": "<img src=x onerror=alert(1)>"},
            {"symbol": "x');alert(1);//"},
            {"symbol": "<svg>"},
            "BRK-B", "RHM.DE", "^VIX", "BTC/USD",
        ]
        symbols = [i["symbol"] for i in tb._normalize_watchlist_items(items)]
        self.assertEqual(symbols, ["AAPL", "BRK-B", "RHM.DE", "^VIX", "BTC/USD"])

    def test_instrument_search_goes_through_authenticated_proxy_session(self):
        class _Resp:
            ok = True
            def json(self):
                return {"items": [{"instrumentId": 1001, "internalSymbolFull": "ZZTEST"}]}
        tb._instrument_id_cache.pop("ZZTEST", None)
        with (
            patch.object(tb, "load_instruments", return_value={}),
            patch.object(tb.ETORO_PROXY_SESSION, "get", return_value=_Resp()) as session_get,
            patch.object(tb.requests, "get", side_effect=AssertionError("unauthenticated proxy call")),
        ):
            iid = tb.get_instrument_id("ZZTEST")
        tb._instrument_id_cache.pop("ZZTEST", None)
        self.assertEqual(iid, 1001)
        self.assertTrue(session_get.called)

    def test_instrument_id_never_takes_unrelated_first_search_hit(self):
        class _Resp:
            ok = True
            def json(self):
                return {"items": [{"instrumentId": -100000}, {"instrumentId": 1, "internalSymbolFull": "EURUSD"}]}
        tb._instrument_id_cache.pop("ZZNONE", None)
        with (
            patch.object(tb, "load_instruments", return_value={}),
            patch.object(tb.ETORO_PROXY_SESSION, "get", return_value=_Resp()),
        ):
            self.assertIsNone(tb.get_instrument_id("ZZNONE"))
        self.assertNotIn("ZZNONE", tb._instrument_id_cache)

    def test_instrument_id_resolves_from_local_instrument_list(self):
        tb._instrument_id_cache.pop("ANT", None)
        with (
            patch.object(tb, "load_instruments", return_value={15781: {"symbol": "ANT", "name": "Anthropic, PBC", "typeID": 5}}),
            patch.object(tb.ETORO_PROXY_SESSION, "get", side_effect=AssertionError("no network needed")),
        ):
            self.assertEqual(tb.get_instrument_id("ant"), 15781)
        tb._instrument_id_cache.pop("ANT", None)

    def test_ohlcv_cache_of_other_instrument_is_discarded(self):
        def raw(iid, price, n=40):
            base = datetime(2026, 10, 1, tzinfo=timezone.utc)
            return {"candles": [{"instrumentId": iid, "candles": [
                {"instrumentID": iid, "fromDate": (base + timedelta(days=i)).strftime("%Y-%m-%dT00:00:00Z"),
                 "open": price, "high": price, "low": price, "close": price, "volume": 1.0}
                for i in range(n)]}]}
        class _Resp:
            def json(self):
                return raw(15781, 115.0)
        tb._instrument_id_cache.pop("ANT", None)
        with (
            patch.object(tb, "cache_read", return_value=raw(999, 4000.0)),
            patch.object(tb, "cache_write") as write,
            patch.object(tb, "load_instruments", return_value={15781: {"symbol": "ANT", "name": "Anthropic, PBC", "typeID": 5}}),
            patch.object(tb, "fetch_with_retry", return_value=_Resp()) as fetch,
            patch.object(tb, "detect_patterns", return_value=[]),
        ):
            out = tb.get_ohlcv(symbol="ANT", period="auto", interval="1d", indicators="", ha=0,
                               account="1", refresh=0, limit=0, before="")
        tb._instrument_id_cache.pop("ANT", None)
        self.assertTrue(fetch.called)
        self.assertTrue(write.called)
        self.assertEqual(out["instrumentId"], 15781)
        self.assertEqual({c["close"] for c in out["data"]}, {115.0})

    def test_ticker_search_uses_etoro_instruments_first(self):
        instruments = {
            15777: {"symbol": "ANT.24-7", "name": "Anthropic 24/7 CFD", "typeID": 5},
            15783: {"symbol": "ANT.RTH", "name": "Anthropic, PBC", "typeID": 5},
            15781: {"symbol": "ANT", "name": "Anthropic, PBC", "typeID": 5},
            1001: {"symbol": "AAPL", "name": "Apple", "typeID": 5},
            3006: {"symbol": "QQQ", "name": "Invesco QQQ Trust", "typeID": 6},
            1048997: {"symbol": "IDN", "name": "Intellicheck Inc", "typeID": 5},
            1006: {"symbol": "INTC", "name": "Intel Corporation", "typeID": 5},
        }
        with (
            patch.object(tb, "load_instruments", return_value=instruments),
            patch.object(tb.requests, "get", side_effect=AssertionError("Yahoo not needed")),
        ):
            # Celé slovo pred začiatkom slova: „intel“ nesmie dať Intellicheck navrch.
            self.assertEqual([r["symbol"] for r in tb.search_ticker_yahoo("intel")], ["INTC", "IDN"])
            by_name = tb.search_ticker_yahoo("anthropic")
            by_sym = tb.search_ticker_yahoo("ant")
            etf = tb.search_ticker_yahoo("qqq")
        self.assertEqual(by_name[0]["symbol"], "ANT")
        self.assertEqual(by_name[0]["instrumentId"], 15781)
        self.assertEqual([r["symbol"] for r in by_sym], ["ANT", "ANT.RTH", "ANT.24-7"])
        self.assertEqual(etf[0]["type"], "ETF")

    def test_frontend_escapes_watchlist_names_and_checks_save_status(self):
        wl = (Path(__file__).parent / "frontend" / "js" / "watchlist.js").read_text(encoding="utf-8")
        self.assertNotIn(">${item.name}<", wl)
        self.assertIn("if (!r.ok) throw new Error('HTTP ' + r.status);", wl)
        home = (Path(__file__).parent / "frontend" / "js" / "home.js").read_text(encoding="utf-8")
        self.assertNotIn(".then(r => r.json())", home)


class SessionCookieExpiryRegressionTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict("os.environ", {"DASH_USER": "test-user", "DASH_PASS": "test-pass"})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.auth = tb._BasicAuth(lambda scope, receive, send: None)

    def _request_with_cookie(self, cookie):
        return type("Request", (), {"cookies": {self.auth.COOKIE_NAME: cookie}})()

    def test_fresh_cookie_is_accepted(self):
        with patch.object(tb._time_module, "time", return_value=1_800_000_000):
            cookie = self.auth._make_cookie_value()
            self.assertTrue(self.auth._has_session_cookie(self._request_with_cookie(cookie)))

    def test_cookie_older_than_30_days_is_rejected(self):
        issued_at = 1_800_000_000
        with patch.object(tb._time_module, "time", return_value=issued_at):
            cookie = self.auth._make_cookie_value()
        with patch.object(tb._time_module, "time", return_value=issued_at + self.auth.SESSION_MAX_AGE + 1):
            self.assertFalse(self.auth._has_session_cookie(self._request_with_cookie(cookie)))

    def test_tampered_signature_is_rejected(self):
        with patch.object(tb._time_module, "time", return_value=1_800_000_000):
            cookie = self.auth._make_cookie_value()
            issued_at, signature = cookie.split(".", 1)
            tampered = f"{issued_at}.{('0' if signature[0] != '0' else '1')}{signature[1:]}"
            self.assertFalse(self.auth._has_session_cookie(self._request_with_cookie(tampered)))

    def test_old_deterministic_format_cookie_is_rejected(self):
        import hashlib
        import hmac

        secret = b"test-user:test-pass"
        old_cookie = hmac.new(secret, b"trading-dashboard-basic-session", hashlib.sha256).hexdigest()
        self.assertFalse(self.auth._has_session_cookie(self._request_with_cookie(old_cookie)))


class EtoroOfficialCloseRegressionTests(unittest.TestCase):
    """Denné P/L a Top pohyby počítajú voči eToro OFICIÁLNEJ zatváracej cene.

    Kedysi voči burzovému close z Massive/yfinance, takže sa denné percento
    rozchádzalo s eToro, ktoré ráta voči vlastnému oficiálnemu close.
    """

    # Tvar odpovede presne podľa živej route (overené 2026-10-07): bez filtra,
    # chýbajúca hodnota = -1 a dátum 0001-01-01, nie null.
    PAYLOAD = [
        {"instrumentId": 1127, "officialClosingPrice": 69.0, "isMarketOpen": False,
         "closingPrices": {"daily": {"price": 68.69, "date": "2026-10-06 00:00:00Z"},
                           "weekly": {"price": 67.0, "date": "2026-10-02 00:00:00Z"},
                           "monthly": {"price": -1, "date": "0001-01-01 00:00:00Z"}}},
        {"instrumentId": 999, "officialClosingPrice": -1, "isMarketOpen": False,
         "closingPrices": {"daily": {"price": -1, "date": "0001-01-01 00:00:00Z"}}},
        {"instrumentId": "bad", "closingPrices": {"daily": {"price": 5.0, "date": "2026-10-06"}}},
    ]

    def setUp(self):
        self._saved = dict(tb._etoro_official_closes)
        tb._etoro_official_closes.update(data=None, fetched_at=0.0, failed_at=0.0)

    def tearDown(self):
        tb._etoro_official_closes.clear()
        tb._etoro_official_closes.update(self._saved)

    def test_parser_reads_daily_and_drops_sentinels(self):
        parsed = tb._parse_etoro_official_closes(self.PAYLOAD)
        self.assertEqual(parsed, {1127: (68.69, "2026-10-06", 67.0, "2026-10-02")})

    def test_weekly_close_parsed_and_missing_weekly_is_none(self):
        payload = [
            {"instrumentId": 7, "closingPrices": {
                "daily": {"price": 10.0, "date": "2026-10-06 00:00:00Z"},
                "weekly": {"price": -1, "date": "0001-01-01 00:00:00Z"}}},
        ]
        self.assertEqual(tb._parse_etoro_official_closes(payload),
                         {7: (10.0, "2026-10-06", None, None)})
        tb._etoro_official_closes.update(
            data=tb._parse_etoro_official_closes(self.PAYLOAD), fetched_at=tb.time.time())
        self.assertEqual(tb._etoro_official_weekly_close(1127), 67.0)
        self.assertIsNone(tb._etoro_official_weekly_close(42))

    def test_old_two_field_disk_cache_still_loads(self):
        """Disk cache spred týždenného close má len (daily, date)."""
        with (
            patch.object(tb, "cache_read", return_value={"closes": {"1127": [68.69, "2026-10-06"]}}),
            patch.object(tb, "cache_age_seconds", return_value=5),
        ):
            self.assertEqual(tb._etoro_official_prev_close(1127), 68.69)
            self.assertIsNone(tb._etoro_official_weekly_close(1127))

    def test_official_close_wins_over_exchange_close(self):
        tb._etoro_official_closes.update(data={1127: (68.69, "2026-10-06")},
                                         fetched_at=tb.time.time())
        with patch.object(tb, "_yf_download_cached") as exchange:
            close = tb._get_market_prev_close("NFLX", "Stock", instrument_id=1127)
        self.assertEqual(close, 68.69)
        exchange.assert_not_called()

    def test_missing_official_falls_back_to_exchange(self):
        tb._etoro_official_closes.update(data={1127: (68.69, "2026-10-06")},
                                         fetched_at=tb.time.time())
        with (
            patch.object(tb, "cache_read", return_value=None),
            patch.object(tb, "_yf_download_cached", return_value="raw"),
            patch.object(tb, "_select_market_prev_close", return_value=(70.5, "2026-10-06")),
            patch.object(tb, "cache_write"),
        ):
            close = tb._get_market_prev_close("ABC", "Stock", instrument_id=555)
        self.assertEqual(close, 70.5)

    def test_without_instrument_id_no_lookup_is_attempted(self):
        """Nedohľadáva sa cez get_instrument_id — ten pri nejasnej zhode vezme prvý titul."""
        with (
            patch.object(tb, "_get_etoro_official_closes") as official,
            patch.object(tb, "get_instrument_id") as lookup,
            patch.object(tb, "cache_read", return_value={"close": 10.0}),
            patch.object(tb, "cache_age_seconds", return_value=1),
        ):
            close = tb._get_market_prev_close("ABC", "Stock")
        self.assertEqual(close, 10.0)
        official.assert_not_called()
        lookup.assert_not_called()

    def test_non_stock_types_are_unchanged(self):
        with (
            patch.object(tb, "_get_etoro_official_closes") as official,
            patch.object(tb, "_get_prev_close", return_value=1.23),
        ):
            close = tb._get_market_prev_close("BTC", "Crypto", instrument_id=100000)
        self.assertEqual(close, 1.23)
        official.assert_not_called()

    def test_single_bulk_fetch_then_cached(self):
        class Resp:
            ok = True
            status_code = 200
            def json(self_inner):
                return EtoroOfficialCloseRegressionTests.PAYLOAD
        with (
            patch.object(tb, "cache_read", return_value=None),
            patch.object(tb, "cache_write"),
            patch.object(tb.ETORO_PROXY_SESSION, "get", return_value=Resp()) as get,
        ):
            for _ in range(5):
                self.assertEqual(tb._etoro_official_prev_close(1127), 68.69)
        self.assertEqual(get.call_count, 1, "650 KB sa nesmie sťahovať pri každej pozícii")

    def test_outage_is_fail_soft_and_not_retried_per_position(self):
        with (
            patch.object(tb, "cache_read", return_value=None),
            patch.object(tb.ETORO_PROXY_SESSION, "get", side_effect=OSError("proxy down")) as get,
        ):
            for _ in range(5):
                self.assertIsNone(tb._etoro_official_prev_close(1127))
        self.assertEqual(get.call_count, 1)


class ConsensusSettingsRegressionTests(unittest.TestCase):
    class _Request:
        def __init__(self, body): self.body = body
        async def json(self): return self.body

    def _post(self, body):
        import asyncio
        return asyncio.run(tb.save_consensus_settings(self._Request(body)))

    @staticmethod
    def frame(n=400):
        import numpy as np
        rng=np.random.default_rng(1301)
        close=100+np.cumsum(rng.normal(0,1.4,n))
        return pd.DataFrame({"Open":close,"High":close+np.abs(rng.normal(0.5,.2,n)),
            "Low":close-np.abs(rng.normal(.5,.2,n)),"Close":close,"Volume":1000.0},
            index=pd.bdate_range("2024-01-01",periods=n))

    def test_default_parameters_are_identical(self):
        frame=self.frame()
        pd.testing.assert_frame_equal(tb.calc_consensus_states(frame),
                                      tb.calc_consensus_states(frame,tb.CONSENSUS_SETTINGS_DEFAULTS))

    def test_threshold_neutral_band_matches_rsi(self):
        frame=self.frame()
        params={**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_mode":"trend","rsi_bull":60,"rsi_bear":40}
        states=tb.calc_consensus_states(frame,params).cs_rsi
        rsi=tb.calc_rsi(frame.Close,params["rsi_period"])
        valid=rsi.notna()
        expected=pd.Series(float("nan"),index=frame.index)
        expected.loc[valid & (rsi>=60)]=1
        expected.loc[valid & (rsi<40)]=-1
        expected.loc[valid & rsi.between(40,60,inclusive="left")]=0
        pd.testing.assert_series_equal(states,expected,check_names=False)

    def test_dip_states_match_oversold_and_overbought_values(self):
        import numpy as np
        frame=self.frame()
        for prefix,series in (("rsi",tb.calc_rsi(frame.Close,tb.CONSENSUS_SETTINGS_DEFAULTS["rsi_period"])),
                              ("stoch",tb.calc_stoch(frame,tb.CONSENSUS_SETTINGS_DEFAULTS["stoch_period"],tb.CONSENSUS_SETTINGS_DEFAULTS["stoch_smooth"]))):
            params={**tb.CONSENSUS_SETTINGS_DEFAULTS,f"{prefix}_mode":"dip"}
            states=tb.calc_consensus_states(frame,params)[f"cs_{prefix}"]
            oversold=params[f"{prefix}_oversold"]; overbought=params[f"{prefix}_overbought"]
            expected=pd.Series(np.nan,index=frame.index,dtype=float)
            valid=series.notna()
            expected.loc[valid & (series<oversold)]=1
            expected.loc[valid & (series>overbought)]=-1
            expected.loc[valid & series.between(oversold,overbought)]=0
            pd.testing.assert_series_equal(states,expected,check_names=False)
            self.assertTrue(states[~valid].isna().all())

    def test_default_rsi_dip_favours_downtrend_while_macd_and_cloud_remain_adverse(self):
        import numpy as np
        close=300-np.arange(220,dtype=float)
        frame=pd.DataFrame({"Open":close,"High":close+0.5,"Low":close-0.5,"Close":close,"Volume":1000.0},
                           index=pd.bdate_range("2024-01-01",periods=len(close)))
        state=tb.calc_consensus_states(frame).iloc[-1]
        self.assertEqual(state.cs_rsi,1)
        self.assertEqual(state.cs_macd,-1)
        self.assertEqual(state.cs_ichi,-1)

    def test_mode_switch_keeps_other_thresholds_on_partial_post(self):
        frame=self.frame()
        dip=tb.calc_consensus_states(frame).cs_rsi
        trend_params={**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_mode":"trend"}
        trend=tb.calc_consensus_states(frame,trend_params).cs_rsi
        self.assertFalse(dip.equals(trend))
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"consensus_settings.json"
            with patch.object(tb,"CONSENSUS_SETTINGS_FILE",path):
                tb._consensus_settings_cache_key=None
                saved=self._post({"rsi_oversold":31,"rsi_overbought":72,"rsi_mode":"trend"})
                switched=self._post({"rsi_mode":"dip"})
                self.assertEqual(switched["rsi_mode"],"dip")
                self.assertEqual(switched["rsi_oversold"],31)
                self.assertEqual(switched["rsi_overbought"],72)

    def test_legacy_settings_file_merges_new_mode_defaults(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"consensus_settings.json"
            legacy={k:v for k,v in tb.CONSENSUS_SETTINGS_DEFAULTS.items()
                    if k not in {"rsi_mode","rsi_oversold","rsi_overbought","stoch_mode","stoch_oversold","stoch_overbought"}}
            path.write_text(json.dumps(legacy),encoding="utf-8")
            with patch.object(tb,"CONSENSUS_SETTINGS_FILE",path):
                tb._consensus_settings_cache_key=None
                loaded=tb.read_consensus_settings()
                for key in ("rsi_mode","rsi_oversold","rsi_overbought","stoch_mode","stoch_oversold","stoch_overbought"):
                    self.assertEqual(loaded[key],tb.CONSENSUS_SETTINGS_DEFAULTS[key])

    def test_custom_periods_match_independent_indicator_computation(self):
        import numpy as np
        frame=self.frame()
        p={**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_mode":"trend","stoch_mode":"trend","rsi_period":21,"stoch_period":18,"stoch_smooth":4,
           "macd_fast":8,"macd_slow":23,"macd_signal":5,"ichi_tenkan":7,"ichi_kijun":22,"ichi_senkou":48}
        actual=tb.calc_consensus_states(frame,p)
        close=frame.Close
        rsi=tb.calc_rsi(close,21)
        _m,_s,hist=tb.calc_macd(close,8,23,5)
        _t,_k,a,b,_c=tb.calc_ichimoku(frame,7,22,48)
        cloud_hi=pd.concat([a,b],axis=1).max(axis=1,skipna=False)
        cloud_lo=pd.concat([a,b],axis=1).min(axis=1,skipna=False)
        stoch=tb.calc_stoch(frame,18,4)
        expected_rsi=pd.Series(np.where(rsi.notna(),np.where(rsi>=50,1,-1),np.nan),index=frame.index)
        expected_stoch=pd.Series(np.where(stoch.notna(),np.where(stoch>=50,1,-1),np.nan),index=frame.index)
        expected_macd=pd.Series(np.where(hist.notna(),np.sign(hist),np.nan),index=frame.index)
        expected_ichi=pd.Series(np.where(close.notna()&cloud_hi.notna()&cloud_lo.notna(),
            np.where(close>cloud_hi,1,np.where(close<cloud_lo,-1,0)),np.nan),index=frame.index)
        for key,expected in (("cs_rsi",expected_rsi),("cs_stoch",expected_stoch),("cs_macd",expected_macd),("cs_ichi",expected_ichi)):
            pd.testing.assert_series_equal(actual[key],expected,check_names=False)
        self.assertFalse(actual.equals(tb.calc_consensus_states(frame)))

    def test_custom_parameters_are_prefix_invariant(self):
        frame=self.frame()
        p={**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_period":19,"stoch_period":17,"stoch_smooth":4,
           "macd_fast":7,"macd_slow":30,"macd_signal":6,"ichi_tenkan":8,"ichi_kijun":24,"ichi_senkou":50}
        full=tb.calc_consensus_states(frame,p)
        for t in (79,161,279,399):
            pd.testing.assert_series_equal(tb.calc_consensus_states(frame.iloc[:t+1],p).iloc[-1],full.iloc[t],check_names=False)

    def test_get_fallback_partial_post_and_invalid_payloads(self):
        bad=[[],{"unknown":1},{"rsi_period":True},{"rsi_bull":"55"},{"rsi_period":2.5},{"rsi_period":201},
             {"stoch_smooth":21},{"macd_signal":1},{"ichi_senkou":301},{"rsi_bull":101},
             {"rsi_bear":51,"rsi_bull":50},{"stoch_bear":51,"stoch_bull":50},
             {"macd_fast":26},{"ichi_tenkan":26},{"ichi_kijun":52}]
        new_bad=[{"rsi_mode":"mean"},{"stoch_mode":True},{"rsi_oversold":"20"},{"rsi_overbought":True},
                 {"rsi_oversold":-0.1},{"rsi_overbought":100.1},{"rsi_oversold":35,"rsi_overbought":35},
                 {"stoch_oversold":"20"},{"stoch_overbought":False},{"stoch_oversold":-1},
                 {"stoch_overbought":101},{"stoch_oversold":80,"stoch_overbought":20},
                 {"rsi_oversold":float("nan")}]
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"consensus_settings.json"
            with patch.object(tb,"CONSENSUS_SETTINGS_FILE",path):
                tb._consensus_settings_cache_key=None
                self.assertEqual(tb.read_consensus_settings(),tb.CONSENSUS_SETTINGS_DEFAULTS)
                path.write_text("{bad",encoding="utf-8")
                self.assertEqual(tb.read_consensus_settings(),tb.CONSENSUS_SETTINGS_DEFAULTS)
                path.unlink()
                saved=self._post({"rsi_period":21,"rsi_bull":55,"rsi_bear":45})
                self.assertEqual(tb.get_consensus_settings(),saved)
                self.assertEqual(saved["macd_fast"],12)
                before=path.read_bytes()
                for payload in ([1],*bad[1:],*new_bad):
                    with self.assertRaises(tb.HTTPException) as ctx:self._post(payload)
                    self.assertEqual(ctx.exception.status_code,400)
                    self.assertEqual(path.read_bytes(),before)

    def test_state_payload_with_custom_parameters_is_strict_json(self):
        states=tb.calc_consensus_states(self.frame(),{**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_period":21})
        json.dumps(tb._consensus_state_payload(states),allow_nan=False)

    def test_chart_indicator_groups_include_used_parameters(self):
        source=self.frame(100)
        candles=[{"time":int(pd.Timestamp(ts).timestamp()),"open":r.Open,"high":r.High,"low":r.Low,"close":r.Close,"volume":r.Volume} for ts,r in source.iterrows()]
        params={**tb.CONSENSUS_SETTINGS_DEFAULTS,"rsi_period":21}
        result=tb._indicators_from_display_candles(candles,consensus_params=params)
        self.assertEqual(result["consensus"]["params"],params)

    def test_frontend_parameterized_rows_and_calls(self):
        root=Path(__file__).parent/"frontend/js"
        core=(root/"core.js").read_text(encoding="utf-8")
        charts=(root/"charts.js").read_text(encoding="utf-8")
        predictive=(root/"predictive.js").read_text(encoding="utf-8")
        self.assertNotIn("const CONSENSUS_ROWS = [['cs_rsi', 'RSI (14)'",core)
        self.assertIn("function consensusRows(params",core)
        self.assertIn("consensusSummary(latest,r.consensusParams)",charts)
        self.assertIn("consensusSummary(states,params)",predictive)
        self.assertRegex(charts,r"attachConsensusTooltip\(r\.consensusChart,[\s\S]*?\(\) => r\.consensusParams \|\| consensusSettings\)")
        self.assertRegex(predictive,r"attachConsensusTooltip\(chart,block,[\s\S]*?,params\)")

    def test_consensus_functions_use_favourable_wording(self):
        core=(Path(__file__).parent/"frontend/js/core.js").read_text(encoding="utf-8")
        rows=core[core.index("function consensusRows("):core.index("function attachConsensusTooltip(")]
        summary_start=core.index("function consensusSummary(")
        for region in (rows,core[summary_start:]):
            self.assertNotIn("býčie",region.casefold())
            self.assertNotIn("medvedie",region.casefold())


class ChartDefaultsRegressionTests(unittest.TestCase):
    """Default view of a NEW panel in the Grafy tab (interval + indicators)."""

    class _Request:
        def __init__(self, body):
            self._body = body

        async def json(self):
            return self._body

    def _post(self, body):
        import asyncio
        return asyncio.run(tb.save_chart_defaults(self._Request(body)))

    def test_missing_or_corrupt_file_falls_back_to_daily_without_indicators(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "chart_defaults.json"
            with patch.object(tb, "CHART_DEFAULTS_FILE", path):
                self.assertEqual(tb.get_chart_defaults()["interval"], "1d")
                path.write_text("{not json", encoding="utf-8")
                data = tb.get_chart_defaults()
        self.assertEqual(data["interval"], "1d")
        self.assertEqual(set(data["indicators"]), set(tb.CHART_DEFAULT_INDICATORS))
        self.assertFalse(any(data["indicators"].values()))

    def test_save_round_trip_and_unlisted_indicators_default_to_off(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "chart_defaults.json"
            with patch.object(tb, "CHART_DEFAULTS_FILE", path):
                saved = self._post({"interval": "1wk", "indicators": {"ema": True, "consensus": True}})
                loaded = tb.get_chart_defaults()
        self.assertEqual(saved, loaded)
        self.assertEqual(loaded["interval"], "1wk")
        self.assertTrue(loaded["indicators"]["ema"] and loaded["indicators"]["consensus"])
        self.assertFalse(loaded["indicators"]["rsi"])

    def test_invalid_payloads_are_rejected_and_nothing_is_written(self):
        bad = [
            {"interval": "2d", "indicators": {}},
            {"interval": "1d", "indicators": {"ema": "yes"}},
            {"interval": "1d", "indicators": {"wizard": True}},
            {"interval": "1d"},
            ["1d"],
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "chart_defaults.json"
            with patch.object(tb, "CHART_DEFAULTS_FILE", path):
                for body in bad:
                    with self.assertRaises(tb.HTTPException) as ctx:
                        self._post(body)
                    self.assertEqual(ctx.exception.status_code, 400)
                self.assertFalse(path.exists())

    def test_frontend_uses_defaults_only_for_grid_panels(self):
        src = (Path(__file__).parent / "frontend" / "js" / "charts.js").read_text(encoding="utf-8")
        self.assertIn("const cfg = chartDefaultPanelCfg(symbol);", src)
        self.assertIn("createPanel(chartDefaultPanelCfg(symbol, geometryForSlot(geometry, i)))", src)
        # Top pohyby keep the daily interval (the mover percentage is daily)
        movers = src.split("items.forEach((m, i) => createPanel({", 1)[1].split("}));", 1)[0]
        self.assertIn("...chartDefaultPanelCfg(m.symbol)", movers)
        self.assertLess(movers.index("...chartDefaultPanelCfg"), movers.index("interval: '1d'"))
        # dock (Portfolio) and the Verdikt panel are deliberately NOT driven by the defaults
        for marker in ("container: 'dock-grid'", "container: 'verdict-grid'"):
            block = src.split(marker, 1)[0][-260:]
            self.assertNotIn("chartDefaultPanelCfg", block)
            self.assertIn("interval: '1d'", block)
        # the JS key list must match what the server accepts
        keys = src.split("const PANEL_VIEW_KEYS = [", 1)[1].split("]", 1)[0].replace("'", "").replace(" ", "").split(",")
        self.assertEqual(sorted(keys), sorted(tb.CHART_DEFAULT_INDICATORS))
        intervals = src.split("const ALL_INTERVALS = [", 1)[1].split("]", 1)[0].replace("'", "").replace(" ", "").split(",")
        self.assertEqual(intervals, list(tb.CHART_DEFAULT_INTERVALS))


class CloudCanvasNullGuardRegressionTests(unittest.TestCase):
    """HA toggle with Ichimoku on: the stale cloud render ran while cloudData was null."""

    def test_cloud_render_guards_null_data_and_overlay_reset_unsubscribes(self):
        src = (Path(__file__).parent / "frontend" / "js" / "charts.js").read_text(encoding="utf-8")
        render = src.split("function render() {", 1)[1].split("const pts = r.cloudData.map", 1)[0]
        self.assertIn("if (!r.cloudData?.length) return;", render)
        reset = src.split("r.cloudData = null;", 1)[0][-400:]
        self.assertIn("unsubscribeVisibleTimeRangeChange(r.cloudCanvasRender)", reset)


class AlphaVantageRemovedRegressionTests(unittest.TestCase):
    def test_removed_routes_are_absent_and_portfolio_news_remains(self):
        paths = {route.path for route in tb.app.routes}
        for path in ("/api/news/{ticker}", "/api/news/clientkey", "/api/news/summary",
                     "/api/news/{ticker}/ingest", "/api/earnings/ingest"):
            self.assertNotIn(path, paths)
        self.assertIn("/api/news/portfolio", paths)

    def test_sources_and_frontend_assets_have_no_provider_references(self):
        root = Path(__file__).parent
        targets = list((root / "backend").rglob("*.py"))
        targets.extend((root / "frontend" / "js").rglob("*"))
        targets.extend((root / "frontend").rglob("*.html"))
        for path in targets:
            if not path.is_file():
                continue
            data = path.read_text(encoding="utf-8").lower()
            self.assertNotIn("alphavantage", data, str(path))
            self.assertNotIn("alpha_vantage", data, str(path))

    def test_removed_frontend_functions_have_no_dangling_references(self):
        root = Path(__file__).parent / "frontend"
        removed = ("newsfeedSentimentCellHtml", "newsfeedLoadSentiment", "newsfeedPatchSentiment",
                   "newsfeedBindSentiment", "newsfeedAvPanelHtml", "newsfeedToggleAv",
                   "pc_openNewsModal", "pc_renderNewsModalBlock", "pc_closeNewsModal",
                   "pc_fetchNews", "pc_refreshNewsModal", "fetchTickerNewsDirect",
                   "newsSummaryFromItems", "newsSentimentBadge", "setPanelNews",
                   "toggleNews")
        files = [p for p in root.rglob("*") if p.is_file()]
        for name in removed:
            for path in files:
                self.assertNotIn(name, path.read_bytes().decode("utf-8", errors="ignore"), f"{name} in {path}")


class ChartPanelGeometryRegressionTests(unittest.TestCase):
    """2026-10-23: Grafy forgot zoom after reload and after Top pohyby / Tickery."""

    def _js(self, expr):
        import subprocess
        src = (Path(__file__).parent / "frontend" / "js" / "charts.js").read_text(encoding="utf-8")
        start = src.index("function panelViewFromRange(")
        end = src.index("function gridPanelGeometry(")
        code = src[start:end] + "\nconsole.log(JSON.stringify(" + expr + "));"
        out = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def test_zoom_survives_prepended_history_and_reload(self):
        # 300 bars, user shows the last 90 with 10 empty bars on the right
        view = self._js("panelViewFromRange({_chartData:new Array(300)}, 219, 309)")
        self.assertEqual(view, {"bars": 90, "right": -10})
        # older history prepended: 600 bars, same zoom must map to the same place
        self.assertEqual(self._js("panelRangeFromView(%s, 600)" % json.dumps(view)), {"from": 519, "to": 609})
        # after reload only 300 bars again
        self.assertEqual(self._js("panelRangeFromView(%s, 300)" % json.dumps(view)), {"from": 219, "to": 309})

    def test_legacy_index_range_keeps_width_and_sticks_to_the_end(self):
        # the broken production value: whole prepended range saved as 300..600
        self.assertEqual(self._js("panelRangeFromView({from:231.5,to:320}, 300)"), {"from": 210.5, "to": 299})

    def test_bulk_replace_and_ticker_change_keep_geometry(self):
        src = (Path(__file__).parent / "frontend" / "js" / "charts.js").read_text(encoding="utf-8")
        movers = src.split("async function openChartTickerSet(", 1)[1].split("saveLayout();", 1)[0]
        self.assertLess(movers.index("gridPanelGeometry()"), movers.index("clearChartPanelsForImport()"))
        self.assertIn("...geometryForSlot(geometry, i)", movers)
        self.assertIn("if (r.loadedChartKey.split('|')[2] !== interval && !r._keepViewOnReload) r.viewRange = null;", src)
        # a zoom started over the ZHODA strip or a sub-chart must count as a user zoom
        gesture = src.split("const markGesture = () =>", 1)[1].split("subscribeVisibleLogicalRangeChange", 1)[0]
        self.assertIn("reg.userAdjustedView = true;", gesture)
        self.assertIn("panel.addEventListener(ev, markGesture, { passive: true, capture: true })", gesture)
        # height saved is the dragged one, not the row-stretched offsetHeight
        self.assertIn("return parseInt(cEl?.style.flexBasis) || cEl?.offsetHeight", src)
        # zoom is re-applied after overlays/sub-charts rebuild the time scale
        load = src.split("applyPanelSeriesData(r, data);", 2)[-1].split("r.etoroPct = null;", 1)[0]
        self.assertLess(load.index("applyOverlays(id, data, r);"), load.rindex("restorePanelView(id, r);"))


class PortfolioChartBasketRegressionTests(unittest.TestCase):
    def test_portfolio_row_menu_offers_the_chart_basket(self):
        src = (Path(__file__).parent / "frontend" / "js" / "portfolio.js").read_text(encoding="utf-8")
        menu = src.split("function onPortRowContextMenu(", 1)[1].split("showContextMenu(", 1)[0]
        self.assertIn("checked: isInChartBasket(sym), action: () => toggleChartBasket(sym)", menu)


class FinvizExportDiagnosticRegressionTests(unittest.TestCase):
    def test_export_diagnostic_parses_csv_and_never_returns_the_key(self):
        class _Resp:
            status_code = 200
            headers = {"content-type": "text/csv"}
            text = "No.,Ticker,Sales YoY TTM,EPS YoY TTM\n1,AAPL,5%,10%\n"
        with patch.dict(tb.os.environ, {"FINVIZ_API_KEY": "secret-finviz-key"}),              patch.object(tb.requests, "get", return_value=_Resp()):
            out = tb.diag_finviz_export(f="idx_ndx")
        self.assertTrue(out["ok"])
        self.assertEqual(out["attempts"][0]["rows"], 1)
        self.assertNotIn("secret-finviz-key", json.dumps(out))

    def test_scrub_masks_finviz_auth_parameter(self):
        self.assertNotIn("abc123", tb._scrub_token("https://elite.finviz.com/export.ashx?v=1&auth=abc123&f=x"))


class FinvizScreenerListFallbackRegressionTests(unittest.TestCase):
    def test_empty_screener_file_falls_back_to_defaults(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "finviz_screeners.json"
            path.write_text("[]", encoding="utf-8")
            with patch.object(tb, "FINVIZ_SCREENERS_FILE", path):
                urls = tb._load_finviz_screeners()
            self.assertEqual(len(urls), 2)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), tb.FINVIZ_DEFAULT_SCREENERS)


class FinvizEliteRedirectRegressionTests(unittest.TestCase):
    class _R:
        def __init__(self, status, location="", text=""):
            self.status_code = status
            self.headers = {"location": location}
            self.content = text.encode("utf-8")
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False

    def test_follows_redirect_within_finviz_only(self):
        csv_text = "Ticker,Company,Sales Year Over Year TTM,EPS Year Over Year TTM" + chr(10) + "AAPL,Apple,5%,10%" + chr(10)
        calls = []
        def fake_get(url, params=None, **kw):
            calls.append(url)
            if len(calls) == 1:
                return self._R(301, "https://elite.finviz.com/export?v=151&auth=x")
            return self._R(200, text=csv_text)
        with patch.object(tb, "_load_finviz_screeners", return_value=["https://finviz.com/screener?v=151&f=idx_ndx"]),              patch.object(tb.requests, "get", side_effect=fake_get):
            scores, _ = tb._fetch_dip_elite_scores("x")
        self.assertIn("AAPL", scores)
        self.assertEqual(calls[1], "https://elite.finviz.com/export?v=151&auth=x")

    def test_redirect_off_finviz_is_refused(self):
        with patch.object(tb, "_load_finviz_screeners", return_value=["https://finviz.com/screener?v=151&f=idx_ndx"]),              patch.object(tb.requests, "get", return_value=self._R(302, "https://evil.example.com/steal")):
            with self.assertRaises(ValueError):
                tb._fetch_dip_elite_scores("x")


class FinvizFullColumnsRegressionTests(unittest.TestCase):
    KEY = "test-finviz-secret"

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        for name, value in {
            "FINVIZ_ELITE_QUOTES_FILE": root / "finviz_elite_quotes.json",
            "DIP_SCORES_FILE": root / "dip_scores.json",
            "DIP_ELITE_STATE_FILE": root / "dip_elite_state.json",
            "DIP_HISTORY_DIR": root / "dip_history",
            "EARNINGS_SYMBOL_DIR": root / "earnings_symbol",
            "YAHOO_INSIGHTS_DIR": root / "insights",
        }.items():
            p = patch.object(tb, name, value)
            p.start()
            self.addCleanup(p.stop)
        for name in ("_prepare_scanner_daily_cache", "start_roic_fundamentals_enrichment"):
            p = patch.object(tb, name, return_value=[])
            p.start()
            self.addCleanup(p.stop)
        p = patch.dict(tb.os.environ, {"FINVIZ_API_KEY": self.KEY})
        p.start()
        self.addCleanup(p.stop)
        p = patch.object(tb, "_load_finviz_screeners", return_value=tb.FINVIZ_DEFAULT_SCREENERS)
        p.start()
        self.addCleanup(p.stop)

    @staticmethod
    def full_csv(symbols):
        headers = ["Ticker", "Company", "Earnings Date", "Target Price", "Analyst Recom", "Sector", "Industry",
                   "Gross Margin", "Empty", "Missing", "Invalid"]
        headers += [f"Additional Column {i}" for i in range(154 - len(headers))]
        stream = io.StringIO()
        writer = csv.DictWriter(stream, fieldnames=headers)
        writer.writeheader()
        for sym in symbols:
            writer.writerow({"Ticker": sym, "Company": f"{sym} Inc", "Earnings Date": "11/4/2026 4:30:00 PM",
                "Target Price": "478.05", "Analyst Recom": "1.7", "Sector": "Technology", "Industry": "Software",
                "Gross Margin": "12.5%", "Empty": "", "Missing": "-", "Invalid": "NaN"})
        return stream.getvalue()

    def quote(self, **changes):
        now = datetime.now(timezone.utc)
        report = (now.date() + tb.timedelta(days=7)).isoformat()
        return {"earnings_date_iso": report, "earnings_time": "amc", "earnings_raw": "raw date",
                "target_price": 478.05, "analyst_recom": 1.7, "sector": "Technology", "industry": "Software",
                "fetched_at": now.isoformat(), **changes}

    def save_quote(self, **changes):
        quote = self.quote(**changes)
        tb._atomic_write_json(tb.FINVIZ_ELITE_QUOTES_FILE, {"AAPL": quote})
        return quote

    def test_earnings_parser_am_pm_and_session_boundaries(self):
        for clock, expected in (("12:00:00 AM", "bmo"), ("8:30:00 AM", "bmo"),
                                ("9:30:00 AM", "bmo"), ("9:30:01 AM", None), ("9:31:00 AM", None),
                                ("12:00:00 PM", None), ("3:59:00 PM", None),
                                ("4:00:00 PM", "amc"), ("4:30:00 PM", "amc")):
            with self.subTest(clock=clock):
                self.assertEqual(tb._parse_finviz_earnings("11/4/2026 " + clock), ("2026-11-04", expected))
        for invalid in (None, "-", "", "not a date"):
            self.assertEqual(tb._parse_finviz_earnings(invalid), (None, None))

    def test_full_parser_keeps_every_column_and_strict_json_types(self):
        row = tb._parse_finviz_full_csv(self.full_csv(["AAPL"]))["AAPL"]
        self.assertEqual(len(row), 154)
        self.assertEqual(row["Company"], "AAPL Inc")
        self.assertEqual(row["Target Price"], 478.05)
        self.assertEqual(row["Gross Margin"], 0.125)
        self.assertEqual(row["Earnings Date"], "11/4/2026 4:30:00 PM")
        for key in ("Empty", "Missing", "Invalid"):
            self.assertIsNone(row[key])
        json.dumps(row, allow_nan=False)

    def test_symbol_mapping_and_held_requests_are_chunked_and_mapped_back(self):
        for original, expected in (("BRK.B", "BRK-B"), ("BRK-B", "BRK-B"), ("ADI.US", "ADI"),
                                   ("CSG.NV", None), ("RHM.DE", None), ("VOD.L", None)):
            self.assertEqual(tb._finviz_symbol(original), expected)
        held = {f"H{i:03d}": {} for i in range(101)}
        held.update({"BRK.B": {}, "ADI.US": {}, "CSG.NV": {}})
        calls = []
        def export(params, key):
            calls.append(params)
            return self.full_csv(params["t"].split(",") if "t" in params else ["AAPL", "BRK-B"])
        with patch.object(tb, "_get_portfolio_holdings", return_value=held), \
             patch.object(tb, "_finviz_elite_get", side_effect=export):
            full, selected, errors = tb._fetch_finviz_full_columns(self.KEY, ["v=151&f=idx_ndx"], ["AAPL", "BRK-B"])
        chunks = [c["t"].split(",") for c in calls if "t" in c]
        self.assertEqual([len(c) for c in chunks], [50, 50, 3])
        self.assertEqual(set(sum(chunks, [])), {tb._finviz_symbol(s) for s in held} - {None})
        self.assertEqual(full["BRK.B"]["Ticker"], "BRK-B")
        self.assertEqual(full["ADI.US"]["Ticker"], "ADI")
        self.assertIn("BRK-B", full)  # scored alias remains available too
        self.assertNotIn("CSG.NV", selected)
        self.assertEqual(errors, [])
        self.assertTrue(all(c["v"] == "152" and len(c["c"].split(",")) == 200 for c in calls))

    def scoring_export(self, params, key):
        if params["v"] != "152":
            return "Ticker,Company,Price,Sales Year Over Year TTM,EPS Year Over Year TTM\nAAPL,Apple,100,5,10\n"
        return self.full_csv(params["t"].split(",") if "t" in params else ["AAPL"])

    def test_held_export_uses_stock_etf_cache_from_both_accounts_without_etoro_calls(self):
        caches = {
            "1": {"data": [{"symbol": "BRK.B", "type": "Stock", "amount": 100, "pnl": 0}]},
            "2": {"data": [{"symbol": "VTI", "type": "ETF", "amount": 100, "pnl": 0},
                           {"symbol": "BTC", "type": "Crypto"}, {"symbol": "CSG.NV", "type": "Stock"}]},
        }
        calls = []
        def export(params, key):
            calls.append(params)
            return self.full_csv(params["t"].split(","))
        with patch.dict(tb._positions_cache, caches, clear=True), \
             patch.object(tb, "_finviz_elite_get", side_effect=export), \
             patch.object(tb.requests, "get", side_effect=AssertionError("Unexpected eToro call")):
            full, held, errors = tb._fetch_finviz_full_columns(self.KEY, [], [])
        self.assertEqual(len(calls), 1)
        self.assertEqual(set(calls[0]["t"].split(",")), {"BRK-B", "VTI"})
        self.assertEqual(set(full), {"BRK.B", "VTI"})
        self.assertEqual(held, {"BRK.B", "VTI"})
        self.assertEqual(errors, [])

    def test_refresh_writes_full_history_and_compact_lookup_without_bloating_scores(self):
        import gzip
        with patch.object(tb, "_get_portfolio_holdings", return_value={"BRK.B": {}, "ADI.US": {}, "CSG.NV": {}}), \
             patch.object(tb, "_finviz_elite_get", side_effect=self.scoring_export) as fetch:
            state = tb.refresh_dip_from_finviz_elite("manual")
        self.assertTrue(state["ok"])
        self.assertTrue(state["full_columns"]["ok"])
        self.assertEqual(fetch.call_count, 5)  # 2 scoring + 2 full screeners + held list
        self.assertEqual([c.args[0]["v"] for c in fetch.call_args_list[:2]], ["151", "150"])
        scores = tb.load_dip_scores()
        self.assertNotIn("full_columns", scores["AAPL"])
        self.assertNotIn("BRK.B", scores)
        with gzip.open(next(tb.DIP_HISTORY_DIR.glob("*.json.gz")), "rt", encoding="utf-8") as handle:
            history = json.load(handle)
        self.assertEqual(len(history["AAPL"]["full_columns"]), 154)
        self.assertEqual(history["AAPL"]["total"], scores["AAPL"]["total"])
        self.assertEqual(set(history["_held"]), {"BRK.B", "ADI.US"})
        self.assertNotIn("total", history["_held"]["BRK.B"])
        lookup = json.loads(tb.FINVIZ_ELITE_QUOTES_FILE.read_text(encoding="utf-8"))
        self.assertEqual(set(lookup), {"AAPL", "BRK.B", "ADI.US"})
        self.assertEqual(lookup["BRK.B"]["earnings_time"], "amc")
        self.assertEqual(lookup["ADI.US"]["target_price"], 478.05)
        self.assertEqual(tb._finviz_elite_quote("ADI.US")["target_price"], 478.05)
        self.assertNotIn(self.KEY, json.dumps([history, scores, lookup, state]))
        self.assertFalse(list(Path(self.temp.name).rglob("*.tmp")))

    def test_full_export_failure_keeps_scoring_and_previous_lookup_and_scrubs_secrets(self):
        self.save_quote()
        previous = tb.FINVIZ_ELITE_QUOTES_FILE.read_bytes()
        def export(params, key):
            if params["v"] == "152":
                raise RuntimeError(f"https://elite.finviz.com/export?auth={key} {key}")
            return self.scoring_export(params, key)
        output = io.StringIO()
        with patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb, "_finviz_elite_get", side_effect=export), patch("sys.stdout", output):
            state = tb.refresh_dip_from_finviz_elite("manual")
        self.assertTrue(state["ok"])
        self.assertFalse(state["full_columns"]["ok"])
        self.assertIn("AAPL", tb.load_dip_scores())
        self.assertEqual(tb.FINVIZ_ELITE_QUOTES_FILE.read_bytes(), previous)
        self.assertNotIn(self.KEY, json.dumps(state) + output.getvalue() + tb.DIP_ELITE_STATE_FILE.read_text())

    def test_lookup_write_failure_does_not_block_score_publication(self):
        original = tb._atomic_write_json
        def write(path, data):
            if path == tb.FINVIZ_ELITE_QUOTES_FILE:
                raise OSError("disk full")
            return original(path, data)
        with patch.object(tb, "_get_portfolio_holdings", return_value={}), \
             patch.object(tb, "_finviz_elite_get", side_effect=self.scoring_export), \
             patch.object(tb, "_atomic_write_json", side_effect=write):
            state = tb.refresh_dip_from_finviz_elite("manual")
        self.assertTrue(state["ok"])
        self.assertFalse(state["full_columns"]["ok"])
        self.assertIn("AAPL", tb.load_dip_scores())

    def test_upcoming_finviz_precedes_negative_symbol_cache_and_records_source(self):
        quote = self.save_quote()
        tb._write_ticker_json_cache(tb.EARNINGS_SYMBOL_DIR / "AAPL.json", {
            "schema_version": tb.EARNINGS_SYMBOL_SCHEMA_VERSION, "date": None,
            "fetched_at": datetime.now(timezone.utc).isoformat()})
        with patch.object(tb, "_earnings_next_date_uncached") as fallback:
            result = tb.get_earnings_for_symbol("AAPL", refresh=0)
            fallback.assert_not_called()
        self.assertEqual(result["date"], quote["earnings_date_iso"])
        self.assertEqual(result["source"], "finviz")
        self.assertEqual(result["time"], "amc")

    def test_past_or_stale_earnings_falls_back_instead_of_becoming_upcoming(self):
        now = datetime.now(timezone.utc)
        for changes in ({"earnings_date_iso": "2026-08-04"}, {"earnings_date_iso": 123},
                        {"fetched_at": (now - tb.timedelta(days=3, seconds=1)).isoformat()}):
            self.save_quote(**changes)
            with patch.object(tb, "_earnings_next_date_uncached", return_value="2026-12-01") as fallback:
                self.assertEqual(tb._earnings_next_date("AAPL", refresh=1), "2026-12-01")
                fallback.assert_called_once_with("AAPL")

    def test_upcoming_cutoff_uses_eastern_date_at_utc_midnight(self):
        now = datetime(2026, 10, 24, 2, tzinfo=timezone.utc)  # still Oct 23 ET
        self.save_quote(earnings_date_iso="2026-10-23", fetched_at=now.isoformat())
        self.assertIsNotNone(tb._finviz_upcoming_earnings("AAPL", now))
        self.assertIsNone(tb._finviz_upcoming_earnings("AAPL", now + tb.timedelta(hours=6)))

    def test_stale_lookup_is_ignored_and_three_day_boundary_is_exact(self):
        now = datetime.now(timezone.utc)
        self.save_quote(fetched_at=(now - tb.timedelta(days=3)).isoformat())
        self.assertIsNotNone(tb._finviz_elite_quote("AAPL", now))
        self.assertIsNone(tb._finviz_elite_quote("AAPL", now + tb.timedelta(seconds=1)))

    def test_bulk_calendar_overlay_preserves_fallbacks_and_source_metadata(self):
        quote = self.save_quote()
        original = {"dates": {"AAPL": "2026-12-01", "MSFT": "2026-12-02"}, "source": "finnhub"}
        result = tb._with_finviz_earnings(original)
        self.assertEqual(result["dates"]["AAPL"], quote["earnings_date_iso"])
        self.assertEqual(result["dates"]["MSFT"], "2026-12-02")
        self.assertEqual(result["sources"]["AAPL"], "finviz")
        self.assertEqual(original["dates"]["AAPL"], "2026-12-01")

    def test_insights_target_finviz_precedence_and_fallback_without_mutating_cache(self):
        cached = {"ticker": "AAPL", "schema_version": tb.INSIGHTS_SCHEMA_VERSION,
                  "fetched_at": datetime.now(timezone.utc).isoformat(),
                  "price_target": {"mean": 123.0, "source": "yahoo", "carried_from": "2026-01-01"},
                  "analyst_consensus": {"buy": 10, "hold": 3, "sell": 1}}
        tb._atomic_write_json(tb.YAHOO_INSIGHTS_DIR / "AAPL.json", cached)
        self.save_quote()
        result = tb.get_ticker_insights("AAPL", refresh=0)
        self.assertEqual(result["price_target"]["mean"], 478.05)
        self.assertEqual(result["price_target"]["source"], "finviz")
        self.assertEqual(result["analyst_consensus"], cached["analyst_consensus"])
        self.assertEqual(result["finviz_analyst_recom"], 1.7)
        for changes in ({"target_price": None}, {"target_price": 0},
                        {"fetched_at": (datetime.now(timezone.utc) - tb.timedelta(days=4)).isoformat()}):
            self.save_quote(**changes)
            self.assertEqual(tb.get_ticker_insights("AAPL", refresh=0)["price_target"], cached["price_target"])
        self.assertEqual(json.loads((tb.YAHOO_INSIGHTS_DIR / "AAPL.json").read_text()), cached)

    def test_shared_get_scrubs_network_exception_and_refuses_redirect_leak(self):
        with patch.object(tb.requests, "get", side_effect=RuntimeError(f"auth={self.KEY} {self.KEY}")):
            with self.assertRaises(ValueError) as caught:
                tb._finviz_elite_get({"v": "152"}, self.KEY)
        self.assertNotIn(self.KEY, str(caught.exception))
        response = FinvizEliteRedirectRegressionTests._R(301, "https://evil.example/steal?auth=" + self.KEY)
        with patch.object(tb.requests, "get", return_value=response) as fetch:
            with self.assertRaises(ValueError) as caught:
                tb._finviz_elite_get({"v": "152"}, self.KEY)
        self.assertEqual(fetch.call_count, 1)
        self.assertNotIn(self.KEY, str(caught.exception))


class FinvizCsvPrimarySourceRegressionTests(unittest.TestCase):
    def test_news_filters_symbol_converts_eastern_and_is_selectable(self):
        now = datetime(2026, 11, 13, 14, 31, 26, tzinfo=timezone.utc).timestamp()
        text = ('Title,Source,Date,Url,Category,Ticker\n'
                'Stocks open higher as Nvidia bounces back,MarketWatch,2026-11-13 09:31:26,https://example.test/nvda,Stock,NVDA\n'
                'Other story,Reuters,2026-11-13 09:31:26,https://example.test/amd,Stock,AMD\n')
        items = tb._parse_finviz_news_csv(text, "NVDA", now)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["published"], now)
        self.assertEqual(items[0]["provider"], "finviz")
        self.assertEqual(tb._select_ticker_news("NVDA", items, now, 3)[0]["title"],
                         "Stocks open higher as Nvidia bounces back")

    def test_earnings_earliest_date_and_finnhub_fallback(self):
        text = ("Date,Ticker,Company\n2026-11-20 08:30,NVDA,NVIDIA\n"
                "2026-11-16 08:30,NVDA,NVIDIA\n2026-11-18 16:00,AMD,AMD\n")
        self.assertEqual(tb._parse_finviz_earnings_csv(text),
                         {"NVDA": "2026-11-16", "AMD": "2026-11-18"})
        tb._earnings_bulk_failed_at = 0
        with patch.object(tb, "_earnings_cache_read", return_value=None), \
             patch.object(tb, "_earnings_fetch_finviz", side_effect=ValueError("HTTP 400")), \
             patch.object(tb, "_earnings_fetch_finnhub", return_value={"NVDA": "2026-11-17"}) as fallback, \
             patch.object(tb, "_earnings_save_cache", side_effect=lambda dates: {"dates": dates, "fetched_at": "now"}), \
             patch.object(tb, "_with_finviz_earnings", side_effect=lambda payload: payload):
            result = tb.get_earnings_calendar(refresh=1)
        fallback.assert_called_once_with()
        self.assertEqual(result["dates"], {"NVDA": "2026-11-17"})
        tb._earnings_bulk_failed_at = 0
        with patch.object(tb, "_earnings_cache_read", return_value=None), \
             patch.object(tb, "_earnings_fetch_finviz", return_value={}), \
             patch.object(tb, "_earnings_fetch_finnhub", return_value={"AMD": "2026-11-18"}) as fallback, \
             patch.object(tb, "_earnings_save_cache", side_effect=lambda dates: {"dates": dates, "fetched_at": "now"}), \
             patch.object(tb, "_with_finviz_earnings", side_effect=lambda payload: payload):
            result = tb.get_earnings_calendar(refresh=1)
        fallback.assert_called_once_with()
        self.assertEqual(result["dates"], {"AMD": "2026-11-18"})

    def test_insider_csv_90_day_summary(self):
        today = date(2026, 11, 13)
        text = ("Ticker,Owner,Owner CIK,Relationship,Date,Transaction,Cost,#Shares,Value ($),#Shares Total,SEC Form 4,SEC Form 4 Link\n"
                "NVDA,Alice,1,Officer,11/10/2026,Buy,10,100,1000,1000,4,https://example.test/1\n"
                "NVDA,Bob,2,Director,10/10/2026,Sale,20,50,2000,2000,4,https://example.test/2\n"
                "NVDA,Cara,3,Officer,11/01/2026,Option Exercise,0,10,500,3000,4,https://example.test/3\n"
                "NVDA,Old,4,Officer,08/01/2026,Buy,10,10,100,10,4,https://example.test/4\n")
        result = tb._parse_finviz_insiders_csv(text, today)
        self.assertEqual((result["buys_90d"], result["sells_90d"]), (1, 1))
        self.assertEqual(result["net_value_90d"], -1000)
        self.assertEqual([item["type"] for item in result["recent"]], ["buy", "sell"])
        self.assertIsNone(tb._parse_finviz_insiders_csv("Ticker,Date,Transaction\n", today))

    def test_insider_finviz_failure_keeps_finnhub_result(self):
        class Response:
            def __init__(self, payload):
                self.payload = payload
            def raise_for_status(self):
                pass
            def json(self):
                return self.payload

        def get(url, **kwargs):
            if url.endswith("insider-transactions"):
                return Response({"data": [{"transactionCode": "P", "change": 10,
                                            "transactionPrice": 5, "transactionDate": "2026-11-10",
                                            "name": "Finnhub Owner"}]})
            if url.endswith("recommendation"):
                return Response([])
            if url.endswith("price-target"):
                return Response({})
            return Response({"metric": {}})

        with patch.dict("os.environ", {"FINNHUB_API_KEY": "test-finnhub", "FINVIZ_API_KEY": "test-finviz"}), \
             patch.object(tb, "_finviz_elite_get", side_effect=ValueError("offline")), \
             patch.object(tb.requests, "get", side_effect=get), \
             patch.object(tb, "_finnhub_earnings_calendar_get", return_value=Response({"earningsCalendar": []})), \
             patch.object(tb, "_fmp_price_target", return_value=None):
            result = tb._insights_fetch_finnhub("NVDA")
        self.assertEqual(result["insider"]["buys_90d"], 1)
        self.assertEqual(result["insider"]["recent"][0]["name"], "Finnhub Owner")


class ChartHealthStructuralBadRegressionTests(unittest.TestCase):
    def frame(self, closes, red_spikes=()):
        idx = pd.date_range("2025-01-01", periods=len(closes), freq="B")
        close = pd.Series(closes, index=idx, dtype=float)
        df = pd.DataFrame({"Open": close * 1.002, "High": close * 1.01, "Low": close * 0.99,
                           "Close": close, "Volume": 1_000_000.0}, index=idx)
        for i in red_spikes:
            df.iloc[i, df.columns.get_loc("Volume")] = 3_000_000.0
            df.iloc[i, df.columns.get_loc("Open")] = df["Close"].iloc[i] * 1.02
        return df

    def test_mild_pullback_near_high_is_not_bad(self):
        # AAPL 2026-12-03: 3,9 % pod maximom, len „pod EMA20“ + nižšie swing high +
        # červené volume spiky. To je Risk, nie poškodený graf.
        up = [100 + i * 0.5 for i in range(200)]
        wiggle = [198.4, 199.4, 199.2, 198.3, 198.2, 195.8, 195.2, 194.8, 193.3, 191.3,
                  193.3, 193.4, 191.9, 192.4, 194.0]
        df = self.frame(up + wiggle, red_spikes=(-4, -2))
        h = tb.chart_health(df, "daily")
        # Presne AAPL vzor: tri mierne −1 = skóre −3, bez štrukturálneho dôvodu.
        self.assertEqual(h["score"], -3, h)
        self.assertEqual(set(h["reasons"]), {"cena pod EMA20", "nižšie swing high", "červené volume spiky"})
        self.assertGreater(h["drawdown_pct"], -8)
        self.assertEqual(h["status"], "risk", h)

    def test_deep_drawdown_with_broken_trend_stays_bad(self):
        up = [100 + i for i in range(150)]
        down = [250 - i * 2.5 for i in range(60)]
        h = tb.chart_health(self.frame(up + down), "daily")
        self.assertEqual(h["status"], "bad", h)


class InboxBrokenRelativeToMarketRegressionTests(unittest.TestCase):
    """2026-12-04: pri plošnej korekcii malo Bad 45 zo 60 pozícií. Inbox hlási
    zlý graf len pri titule výrazne slabšom než QQQ; chýbajúce RS sa ukáže."""

    def inbox(self, rows):
        holdings = {r["ticker"]: {"pnl": 0, "pnl_pct": 0} for r in rows}
        with (patch.object(tb, "_investor_view_cache", {}),
              patch.object(tb, "_get_portfolio_holdings", return_value=holdings),
              patch.object(tb, "_dash_settings", return_value=dict(tb.DASH_SETTINGS_DEFAULTS)),
              patch.object(tb, "get_dca_candidates", side_effect=RuntimeError("off")),
              patch.object(tb, "get_earnings_calendar_view", side_effect=RuntimeError("off")),
              patch.object(tb, "_news_thesis_alerts", return_value=[]),
              patch.object(tb, "enrich_scanner_payload", side_effect=lambda p: p),
              patch.object(tb, "load_scanner_cache", return_value={"results": rows})):
            data = tb.get_investor_inbox(refresh=1)
        return {i["ticker"] for i in data["items"] if "broken" in (i.get("kinds") or [i.get("kind")])}

    def row(self, ticker, rs):
        return {"ticker": ticker, "chart_health": {"weekly": {"status": "bad"}},
                "relative_strength": {"benchmark": "QQQ", "rs_3m_pp": rs}}

    def test_only_market_laggards_and_unknown_rs_are_flagged(self):
        flagged = self.inbox([self.row("WITHMKT", -4.0), self.row("EDGE", -10.0),
                              self.row("LAGGARD", -25.0), self.row("NORS", None)])
        self.assertEqual(flagged, {"EDGE", "LAGGARD", "NORS"})


class CacheTokenRegressionTests(unittest.TestCase):
    def test_all_js_and_css_tags_share_one_cache_token(self):
        # Rozdelené tokeny (2026-12-04) spôsobili, že zmena newsfeed.js sa
        # nebumpla a prehliadače by držali starý JS pod `immutable` cache.
        html = (Path(__file__).parent / "frontend" / "trading_dashboard.html").read_text(encoding="utf-8")
        tokens = set(re.findall(r"\.(?:js|css)\?v=([A-Za-z0-9_-]+)", html))
        self.assertEqual(len(tokens), 1, tokens)


class GraphiteThemeRegressionTests(unittest.TestCase):
    ROOT = Path(__file__).parent / "frontend"

    def test_theme_hangs_on_html_attribute_set_before_stylesheet(self):
        # Graphite kedysi visel na body:has(#checkbox:checked) — premenovanie
        # checkboxu by tému ticho vyplo a po reloade blikal pôvodný vzhľad.
        html = (self.ROOT / "trading_dashboard.html").read_text(encoding="utf-8")
        css = (self.ROOT / "dashboard.css").read_text(encoding="utf-8")
        self.assertNotIn(":has(#graphite-charts-toggle", css)
        self.assertIn('[data-graphite="1"]', css)
        boot = html.index("dataset.graphite = '1'")
        self.assertLess(boot, html.index('rel="stylesheet" href="/dashboard.css'))
        self.assertIn("td_graphite", (self.ROOT / "js" / "main.js").read_text(encoding="utf-8"))

    def test_chart_canvas_and_panel_background_share_one_variable(self):
        css = (self.ROOT / "dashboard.css").read_text(encoding="utf-8")
        charts = (self.ROOT / "js" / "charts.js").read_text(encoding="utf-8")
        self.assertIn("--chart-bg:", css)
        self.assertIn("background: var(--chart-bg)", css)
        self.assertIn("getPropertyValue('--chart-bg')", charts)


class NewsThesisGuardRegressionTests(unittest.TestCase):
    """Gemini Decision v2: strážca tézy + výsledok earnings (2026-12-04)."""

    def probs(self, **kw):
        base = {k: 0.01 for k in tb.NEWS_DECISION_QUESTIONS}
        base.update(kw)
        return base

    def test_flags_require_own_results_and_threshold(self):
        f = tb._news_decision_flags(self.probs(results=0.98, beat=0.98, guide_up=0.99, bull=0.97))
        self.assertEqual((f["earnings"], f["guidance"], f["thesis"]), ("beat", "up", False))
        # Preview „what to expect“: žiadny výsledok, aj keď beat vyzerá náhodne vysoko.
        self.assertIsNone(tb._news_decision_flags(self.probs(results=0.01, beat=0.7))["earnings"])
        self.assertTrue(tb._news_decision_flags(self.probs(thesis_risk=0.97))["thesis"])
        self.assertFalse(tb._news_decision_flags(self.probs(thesis_risk=0.59))["thesis"])
        self.assertEqual(tb._news_decision_flags(self.probs(guide_down=0.99))["guidance"], "down")

    def test_classify_asks_all_questions_in_one_call(self):
        class _Resp:
            def raise_for_status(self):
                pass
            def json(self):
                return {"answers": {k: {"noul": 0.5} for k in tb.NEWS_DECISION_QUESTIONS}}
        with patch.object(tb.requests, "post", return_value=_Resp()) as post:
            out = tb._news_sentiment_classify("SMCI", "Auditor resigns", "k")
        self.assertEqual(post.call_count, 1)
        self.assertEqual(set(post.call_args.kwargs["json"]["questions"]), set(tb.NEWS_DECISION_QUESTIONS))
        self.assertIn("SMCI", post.call_args.kwargs["json"]["questions"]["thesis_risk"]["instructions"])
        self.assertEqual(out["v"], tb.NEWS_SENTIMENT_VERSION)
        self.assertIn("flags", out)

    def test_old_v1_entries_are_reclassified(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "news_sentiment.json"
            path.write_text(json.dumps({"https://x/1": {"bull": 0.9, "bear": 0.1, "label": "bull"}}), encoding="utf-8")
            fresh = {"bull": 0.9, "bear": 0.1, "label": "bull", "v": tb.NEWS_SENTIMENT_VERSION, "flags": {}}
            with patch.object(tb, "NEWS_SENTIMENT_FILE", path), \
                 patch.dict("os.environ", {"GOOGLE_API_KEY": "k"}), \
                 patch.object(tb, "_news_sentiment_classify", return_value=fresh) as classify:
                out = tb.post_news_sentiment({"items": [{"ticker": "AMD", "title": "t", "url": "https://x/1"}]})
            self.assertEqual(classify.call_count, 1)
            self.assertEqual(out["results"]["https://x/1"]["v"], tb.NEWS_SENTIMENT_VERSION)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["https://x/1"]["v"], tb.NEWS_SENTIMENT_VERSION)

    def test_alerts_only_for_held_recent_flagged_news(self):
        now = tb._time_module.time()
        news = {
            "SMCI": {"ts": now, "items": [{"title": "Auditor resigns", "url": "https://n/1", "kind": "wire",
                                           "source": "Reuters", "published": now - 3600, "age_hours": 1}]},
            "NCLH": {"ts": now, "items": [{"title": "Cuts outlook", "url": "https://n/2", "kind": "wire",
                                           "source": "AP", "published": now - 3600, "age_hours": 1}]},
            "AAPL": {"ts": now, "items": [{"title": "Fraud probe", "url": "https://n/3", "kind": "wire",
                                           "source": "AP", "published": now - 3600, "age_hours": 1}]},
        }
        v = tb.NEWS_SENTIMENT_VERSION
        store = {"https://n/1": {"v": v, "thesis_risk": 0.97, "flags": {"thesis": True}},
                 "https://n/2": {"v": v, "guide_down": 0.99, "flags": {"thesis": False, "guidance": "down"}},
                 "https://n/3": {"v": v, "thesis_risk": 0.9, "flags": {"thesis": True}}}
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "portfolio_news_v2.json").write_text(json.dumps(news), encoding="utf-8")
            with patch.object(tb, "DATA_ROOT", Path(tmp)), \
                 patch.object(tb, "_load_news_sentiment_store", return_value=store), \
                 patch.object(tb, "_recent_cached_news", side_effect=lambda items, now: items):
                alerts = tb._news_thesis_alerts({"SMCI": {}, "NCLH": {}})
        self.assertEqual([(a["ticker"], a["kind"]) for a in alerts], [("SMCI", "thesis"), ("NCLH", "guidance_down")])


class PositionPriceFxRegressionTests(unittest.TestCase):
    """Reálne čísla z eToro 2026-12-10: NOVO-B.CO je v DKK, P/L v USD."""

    def test_non_usd_position_gets_conversion(self):
        fx = tb._position_price_fx(50.0, 1, 5.05, 1.317193, 288.3, True)
        self.assertAlmostEqual(fx, 0.145, places=3)

    def test_usd_like_position_stays_exactly_one(self):
        self.assertEqual(tb._position_price_fx(160.0, 1, 7.46, 2.536461, 66.02, True), 1.0)
        # Poplatok/zaokrúhlenie do 3 % nesmie americký titul deformovať.
        self.assertEqual(tb._position_price_fx(40.0, 1, -1.0, 2.0, 20.0, True), 1.0)

    def test_short_and_missing_data(self):
        # Short: hodnota = amount - pnl.
        self.assertAlmostEqual(tb._position_price_fx(100.0, 1, 10.0, 10.0, 60.0, False), 0.15, places=6)
        self.assertEqual(tb._position_price_fx(100.0, 1, 0, 0, 0, True), 1.0)
        self.assertEqual(tb._position_price_fx(None, None, None, None, None, True), 1.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
