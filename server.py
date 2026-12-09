import json
import os
from datetime import date
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit
from uuid import uuid4

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data" / "campaigns.json"
WRITE_LOCK = Lock()
DEFAULT_STATUSES = ["To do", "In progress", "Review", "Go live", "Invoice", "Paid"]
FIELDS = (
    "name", "brand", "status", "contact", "deliverables", "goLive", "fee",
    "brief", "invoice", "notes", "costcoItem", "igTag", "tiktok", "hashtags",
    "campaignLink", "usage", "timeline",
)


def read_data():
    if DATA.exists():
        return json.loads(DATA.read_text(encoding="utf-8"))
    return {"statuses": DEFAULT_STATUSES.copy(), "campaigns": []}


def save_data(data):
    DATA.parent.mkdir(exist_ok=True)
    temporary = DATA.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    temporary.replace(DATA)


class Handler(SimpleHTTPRequestHandler):
    timeout = 10

    def send_json(self, status, data):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/campaigns":
            try:
                self.send_json(200, read_data())
            except (OSError, ValueError):
                self.send_json(500, {"error": "Could not read the campaign file."})
        elif path in ("/", "/index.html", "/app.js", "/styles.css"):
            super().do_GET()
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path not in ("/api/campaigns", "/api/statuses"):
            self.send_error(404)
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(415, {"error": "Expected JSON."})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 100_000:
                raise ValueError("Invalid request size.")
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError("Expected an object.")
            with WRITE_LOCK:
                status, result = self.update_data(payload)
        except (ValueError, UnicodeError) as error:
            self.send_json(400, {"error": str(error)})
            return
        except OSError:
            self.send_json(500, {"error": "Could not save the campaign file."})
            return
        self.send_json(status, result)

    def update_data(self, payload):
        data = read_data()
        if self.path == "/api/statuses":
            status = str(payload.get("name", "")).strip()
            if not status or len(status) > 40:
                raise ValueError("Enter a status between 1 and 40 characters.")
            if any(item.casefold() == status.casefold() for item in data["statuses"]):
                raise ValueError("That status already exists.")
            data["statuses"].append(status)
            result = data["statuses"]
        else:
            campaign = {field: str(payload[field]).strip() for field in FIELDS if field in payload}
            if not campaign.get("name"):
                raise ValueError("Enter a campaign name.")
            if campaign.get("status") not in data["statuses"]:
                raise ValueError("Choose a valid status.")
            if campaign.get("goLive"):
                campaign["goLive"] = date.fromisoformat(campaign["goLive"]).isoformat()
            campaign["id"] = payload.get("id") or uuid4().hex
            if payload.get("id"):
                for index, existing in enumerate(data["campaigns"]):
                    if existing["id"] == campaign["id"]:
                        campaign = existing | campaign
                        data["campaigns"][index] = campaign
                        break
                else:
                    return 404, {"error": "Campaign could not be found."}
            else:
                campaign = dict.fromkeys(FIELDS, "") | campaign
                data["campaigns"].insert(0, campaign)
            result = campaign
        save_data(data)
        return 200, result

    def do_HEAD(self):
        if urlsplit(self.path).path in ("/", "/index.html", "/app.js", "/styles.css"):
            super().do_HEAD()
        else:
            self.send_error(404)


if __name__ == "__main__":
    port = int(os.environ.get("CRM_PORT", "8765"))
    with ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=ROOT)) as server:
        print(f"Campaign tracker running at http://127.0.0.1:{port}", flush=True)
        server.serve_forever()
