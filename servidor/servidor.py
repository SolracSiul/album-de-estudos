#!/usr/bin/env python3
"""Guarda o álbum cifrado. Só biblioteca padrão, um arquivo em disco, um processo.

O navegador cifra antes de enviar: aqui só passam bytes que o servidor não sabe ler.
GET  /album  devolve o álbum (ETag identifica a versão; 304 se não mudou)
PUT  /album  grava, só se o aparelho partiu da versão atual (If-Match); senão 412
GET  /saude  responde "ok"
"""
import hashlib
import hmac
import os
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ORIGEM = os.environ.get("ALBUM_ORIGEM", "https://solracsiul.github.io")
ESCUTA = os.environ.get("ALBUM_ESCUTA", "127.0.0.1")
PORTA = int(os.environ.get("ALBUM_PORTA", "8787"))
ARQUIVO = Path(os.environ.get("STATE_DIRECTORY", ".")) / "album.bin"
CHAVE = Path(os.environ.get("ALBUM_CHAVE", "/etc/album/chave.sha256")).read_text().strip()
LIMITE = 5 * 1024 * 1024


def versao(dados):
    return '"' + hashlib.sha256(dados).hexdigest()[:32] + '"'


def grava(dados):
    """Grava ao lado e troca de uma vez: uma queda de energia nunca deixa o arquivo pela metade."""
    fd, tmp = tempfile.mkstemp(dir=ARQUIVO.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(dados)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, ARQUIVO)
    except BaseException:
        os.unlink(tmp)
        raise


class Album(BaseHTTPRequestHandler):
    timeout = 10
    server_version = "album"
    sys_version = ""

    def responde(self, status, corpo=b"", **cabecalhos):
        self.send_response(status)
        if self.headers.get("Origin") == ORIGEM:
            self.send_header("Access-Control-Allow-Origin", ORIGEM)
            self.send_header("Access-Control-Expose-Headers", "ETag")
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for nome, valor in cabecalhos.items():
            self.send_header(nome.replace("_", "-"), valor)
        if status != 304:
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def autorizado(self):
        token = self.headers.get("Authorization", "").removeprefix("Bearer ")
        if hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), CHAVE):
            return True
        self.responde(401)
        return False

    def atual(self):
        try:
            return ARQUIVO.read_bytes()
        except FileNotFoundError:
            return None

    def do_OPTIONS(self):
        self.responde(
            204,
            Access_Control_Allow_Methods="GET, PUT",
            Access_Control_Allow_Headers="Authorization, If-Match, If-None-Match, Content-Type",
            Access_Control_Max_Age="86400",
        )

    def do_GET(self):
        if self.path == "/saude":
            return self.responde(200, b"ok")
        if self.path != "/album":
            return self.responde(404)
        if not self.autorizado():
            return
        dados = self.atual()
        if dados is None:
            return self.responde(204)
        etag = versao(dados)
        if self.headers.get("If-None-Match") == etag:
            return self.responde(304, ETag=etag)
        self.responde(200, dados, ETag=etag)

    def do_PUT(self):
        if self.path != "/album":
            return self.responde(404)
        if not self.autorizado():
            return
        try:
            tamanho = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.responde(411)
        if not 0 < tamanho <= LIMITE:
            return self.responde(413)
        novo = self.rfile.read(tamanho)
        if len(novo) != tamanho:
            return self.responde(400)
        dados = self.atual()
        # primeira gravação: If-None-Match: *  |  seguintes: If-Match com a versão lida
        if dados is None:
            pode = self.headers.get("If-None-Match") == "*"
        else:
            pode = self.headers.get("If-Match") == versao(dados)
        if not pode:
            return self.responde(412)
        grava(novo)
        self.responde(200, ETag=versao(novo))

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    HTTPServer((ESCUTA, PORTA), Album).serve_forever()
