"""Creates CSV files of a chosen size to show the plan upload limits (Starter 5 MB, Professional 15 MB, Enterprise 25 MB).
The files are synthetic and a few hundred thousand rows long, so they are not kept in git (see .gitignore).
Usage:  python make_size_samples.py [output folder]
"""
import csv, math, os, random, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'size')
os.makedirs(OUT, exist_ok=True)
MB = 1024 * 1024
TARGETS = [  # file name, target size in MB, what happens
    ('size_4MB_fits_every_plan.csv', 4.0),
    ('size_6MB_over_Starter.csv', 6.0),
    ('size_17MB_over_Professional.csv', 17.0),
    ('size_27MB_over_every_plan.csv', 27.0),
]
sig = lambda x: 1 / (1 + math.exp(-x))


def make(name, mb):
    r = random.Random(int(mb * 10))
    path = os.path.join(OUT, name)
    limit = int(mb * MB)
    written = 0
    rows = 0
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        head = ['applicant_id', 'gender', 'annual_income', 'credit_score', 'employment_years', 'actual_repaid', 'model_approved', 'application_note']
        w.writerow(head); f.flush()
        while True:
            rows += 1
            g = 'Male' if r.random() < 0.5 else 'Female'
            income = int(min(250000, max(12000, r.lognormvariate(10.6, 0.5))))
            score = int(min(850, max(450, r.gauss(660, 70))))
            emp = min(30, int(r.expovariate(0.15)))
            v = 0.012 * (score - 660) + 0.000008 * (income - 40000) + 0.03 * min(emp, 10)
            s = v + r.gauss(0, 0.45) - (0.3 if g == 'Female' else 0)
            w.writerow([f'R{rows:07d}', g, income, score, emp, int(r.random() < sig(v)), int(s > 0), ''.join(r.choices('abcdefghijklmnopqrstuvwxyz0123456789', k=40))])
            if rows % 2000 == 0:
                f.flush()
                if f.tell() >= limit - 400: break
    print(f'{name}: {rows} rows, {os.path.getsize(path) / MB:.2f} MB')


for n, mb in TARGETS:
    make(n, mb)
