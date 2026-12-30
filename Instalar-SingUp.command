#!/bin/bash
set -e
cd "$(dirname "$0")"
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
cd apps/frontend
npm ci
npm run build
echo 'Listo. Abrí Iniciar-SingUp.command.'
