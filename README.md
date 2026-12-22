# Quantum

Un chat con inteligencia artificial, gratis y en español. Es un proyecto personal de Juan Ignacio Manfredo.

En este repositorio viven las dos versiones:

| Versión | Dónde está | Qué es |
|---|---|---|
| **Quantum 2** | [`web/`](web/) | La actual: una página web con 7 IAs gratis, modo Auto, comparar, plugins y claves propias. Corre en Cloudflare. |
| **Quantum 1** | `main.py` | La primera: un chat en Python con Streamlit y los modelos GPT-OSS de Groq. Queda como historia. |

## Quantum 2

Todo lo que hace falta para probarla, publicarla y cuidarla está en [`web/README.md`](web/README.md). El diseño y el plan están en `docs/superpowers/`.

## Quantum 1

Necesita Python 3.10 a 3.13 y una clave de [Groq](https://console.groq.com/keys).

```bash
python -m venv .venv
source .venv/bin/activate        # en Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Creá el archivo `.streamlit/secrets.toml` con tu clave. No se sube a GitHub: está en `.gitignore`.

```toml
CLAVE_API = "tu clave de Groq"
```

Y después:

```bash
streamlit run main.py
```
