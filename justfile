# Python 3.9+ with its standard library is sufficient.
python := env_var_or_default("PYTHON", if os_family() == "windows" { "python" } else { "python3" })

default:
    @just --list

# Generate dist/yiju.html. No network or Node.js required.
single:
    "{{python}}" tools/single.py

# Run the multi-file version locally.
serve port="8080":
    "{{python}}" -m http.server {{quote(port)}} --bind 127.0.0.1

# Run the expression and scoring tests (Node 18+).
test:
    node --test tests/*.test.cjs
