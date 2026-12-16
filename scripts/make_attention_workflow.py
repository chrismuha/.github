from pathlib import Path
from textwrap import indent

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / ".github/workflows/attention-email.yml"


def render():
    smtp = (ROOT / "scripts/send_email.py").read_text()
    sender = smtp[smtp.index("def send_message("):smtp.index("def main():")]
    content = (ROOT / "scripts/attention_email.py").read_text()
    code = "import smtplib, ssl, time\n" + sender + content + "\ndeliver(os.environ, send_message)\n"
    return """name: Shared repository alerts
on:
  workflow_call:
    inputs:
      rows:
        type: string
        required: true
      preview:
        type: boolean
        default: true
    secrets:
      GMAIL_APP_PASSWORD:
        required: true

permissions: {}
jobs:
  email:
    if: github.repository == 'chrismuha/mcr-dev-tools' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Validate and deliver repository alerts
        shell: python
        env:
          ALERT_ROWS: ${{ inputs.rows }}
          PREVIEW: ${{ inputs.preview }}
          MAIL_FROM: ${{ vars.COMMIT_EMAIL_FROM }}
          MAIL_TO: ${{ vars.COMMIT_EMAIL_TO }}
          MAIL_PASSWORD: ${{ secrets.GMAIL_APP_PASSWORD }}
        run: |
""" + indent(code, "          ")


if __name__ == "__main__":
    TARGET.write_text(render())
