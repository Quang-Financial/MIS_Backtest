"""Offline guard. Fetch canonical manifest from GitHub before use."""
import argparse
import hashlib
import json
from pathlib import Path

def main():
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["VERSION", "VERIFY", "AUDIT", "USAGE"])
    p.add_argument("--manifest", type=Path, default=Path(__file__).with_name("protocol.json"))
    p.add_argument("--expected-sha256")
    p.add_argument("--observed", type=Path)
    a = p.parse_args()
    try:
        raw = a.manifest.read_bytes()
        cfg = json.loads(raw)
        digest = hashlib.sha256(raw).hexdigest()
        result = {"protocol": cfg["protocol"], "eco_mode": cfg["eco_mode"], "sha256": digest}
        if a.command == "VERSION":
            result["status"] = "DECLARED"
        elif a.command == "VERIFY":
            obs = json.loads(a.observed.read_text()) if a.observed else {}
            keys = ("protocol", "eco_mode", "python_first", "delta_only", "polling_seconds", "idle_stop_seconds", "background_polling", "paid_api_allowed", "oauth_expansion_allowed", "retry_unchanged_blocker")
            mismatch = [k for k in keys if k not in obs or type(obs[k]) is not type(cfg[k]) or obs[k] != cfg[k]]
            result.update(status="PASS" if a.expected_sha256 == digest and not mismatch and cfg["status"] == "ACTIVE" else "BLOCKED", mismatches=mismatch, scope="manifest and declared configuration only")
        elif a.command == "AUDIT":
            result.update(status="UNVERIFIED", note="Independent task logs required; configuration alone is not proof of behavior.")
        else:
            result.update(status="UNMEASURED", note="Provider usage before/after and matched baseline required.")
        print(json.dumps(result))
        return 0 if result["status"] in ("PASS", "DECLARED") else 2
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(json.dumps({"status":"BLOCKED","error":type(e).__name__}))
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
