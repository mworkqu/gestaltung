#!/usr/bin/env python3
"""Minimal App Store Connect API client: JWT via openssl, stdlib only.

  ASC_KEY=<path to .p8> ASC_KID=<key id> ASC_ISS=<issuer id> \
    asc.py GET  /v1/builds?filter[app]=...
    asc.py PATCH /v1/builds/<id> '<json>'

Prints status and body. Never prints the private key.
"""
import base64, json, os, subprocess, sys, time, urllib.error, urllib.request

KEY = os.environ["ASC_KEY"]
KID = os.environ["ASC_KID"]
ISS = os.environ["ASC_ISS"]

b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def token():
    hdr = b64(json.dumps({"alg": "ES256", "kid": KID, "typ": "JWT"}).encode())
    now = int(time.time())
    pl = b64(json.dumps({"iss": ISS, "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}).encode())
    der = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", KEY],
        input=f"{hdr}.{pl}".encode(), capture_output=True, check=True,
    ).stdout

    def ints(d):
        assert d[0] == 0x30
        i = 2 if d[1] < 0x80 else 2 + (d[1] & 0x7F)
        out = []
        for _ in range(2):
            assert d[i] == 0x02
            n = d[i + 1]
            out.append(d[i + 2:i + 2 + n])
            i += 2 + n
        return out

    sig = b"".join(x.lstrip(b"\0").rjust(32, b"\0") for x in ints(der))
    return f"{hdr}.{pl}.{b64(sig)}"


def call(method, path, body=None):
    url = "https://api.appstoreconnect.apple.com" + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": "Bearer " + token(),
        "Content-Type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw


if __name__ == "__main__":
    method, path = sys.argv[1], sys.argv[2]
    body = json.loads(sys.argv[3]) if len(sys.argv) > 3 else None
    status, out = call(method, path, body)
    print("HTTP", status)
    print(json.dumps(out, indent=2)[:4000] if isinstance(out, (dict, list)) else out[:4000])
