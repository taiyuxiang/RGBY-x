"""Read only the final answer in a compatible local Word record, on its originating Windows account."""

import base64
import hashlib
import hmac
import json
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

PART = "customXml/research.xml"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check_document(path):
    import win32crypt

    with ZipFile(path) as doc:
        files = doc.infolist()
        if not (
            len(files) < 128
            and len(set(doc.namelist())) == len(files)
            and sum(o.file_size for o in files) <= 96 * 1024 * 1024
            and doc.getinfo(PART).file_size <= 24 * 1024 * 1024
        ):
            raise ValueError("unexpected document")
        xml = doc.read(PART)
        if b"<!" in xml or b"\0" in xml:
            raise ValueError("unsupported record")
        node = ET.fromstring(xml)
        if node.tag != "{urn:local:formal:2}state" or not node.text:
            raise ValueError("not a compatible seal")
        record = json.loads(node.text)
        key = record["id"]
        if not re.fullmatch(r"[0-9]{8}-[0-9a-f]{12}", key) or record.get("schema") != 2:
            raise ValueError("bad record identity")
        payload = [
            key,
            sha(node.text.encode()),
            {item.filename: sha(doc.read(item)) for item in files if item.filename != PART},
        ]
        expected = hashlib.sha256(
            json.dumps(
                payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False
            ).encode()
        ).digest()
        stamp = base64.b64decode(node.attrib["stamp"], validate=True)
        if not 1 <= len(stamp) <= 65536:
            raise ValueError("invalid document stamp")
        bound = win32crypt.CryptUnprotectData(stamp, b"Codex formal research v2", None, None, 1)[1]
        if not hmac.compare_digest(bound, expected):
            raise ValueError("document modified")
        if record.get("phase") not in ("closed", "final") or not record.get("receipt"):
            raise ValueError("incomplete record")
        if sha(record["answer"].encode()) != record["proof"]["body"]:
            raise ValueError("answer changed")
        return record["answer"]
