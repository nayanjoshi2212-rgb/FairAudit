"""Opens a generated report PDF with an independent reader (pypdf) and checks its content.
Usage: python verify_pdf.py <file.pdf>   (exit 0 = ok)
"""
import sys

from pypdf import PdfReader

reader = PdfReader(sys.argv[1])
text = "\n".join(page.extract_text() or "" for page in reader.pages)
required = ["Fairness Audit Report", "Overall risk", "Demographic parity difference", "Disparate impact ratio",
            "Recommendations", "Methodology and limitations", "Policy version"]
missing = [r for r in required if r not in text]
if len(reader.pages) < 1:
    print("no pages"); sys.exit(2)
if missing:
    print("missing text:", missing); sys.exit(3)
print(f"ok: {len(reader.pages)} page(s), {len(text)} characters")
