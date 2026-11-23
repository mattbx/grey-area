#!/usr/bin/env python3
"""Run a server on a port of this Mac only (127.0.0.1), handing it the listening socket.

  listen-local.py PORT COMMAND [ARGS...]

Binds 127.0.0.1:PORT, puts the socket on file descriptor 3, then becomes COMMAND, which
must take the socket as fd 3. run-norns-mac.sh uses it for maiden ("server --fd 3"): on the
device maiden gets its socket the same way, from systemd, and on its own it would listen on
every network interface. maiden can read and write every file in dust and runs no access
checks, so here it is reachable from this Mac only.
"""
import os
import socket
import sys


def main():
    if len(sys.argv) < 3:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    port = int(sys.argv[1])
    cmd = sys.argv[2:]
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        s.bind(("127.0.0.1", port))
    except OSError as e:
        print(f"listen-local: can't use 127.0.0.1:{port}: {e}", file=sys.stderr)
        return 1
    s.listen(128)
    if s.fileno() != 3:
        os.dup2(s.fileno(), 3)
    os.set_inheritable(3, True)
    os.execv(cmd[0], cmd)


if __name__ == "__main__":
    sys.exit(main())
