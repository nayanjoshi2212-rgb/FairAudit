import numpy as np, pandas as pd
rng = np.random.default_rng(7)
n = 1200
gender = rng.choice(['Male','Female'], n, p=[0.58,0.42])
age = rng.choice(['18-25','26-40','41-60','60+'], n, p=[0.18,0.42,0.30,0.10])
income = rng.normal(52000, 18000, n).clip(12000, 200000).round(0)
credit = rng.normal(690, 70, n).clip(300, 850).round(0)
emp_years = rng.integers(0, 25, n)
# true creditworthiness: depends only on legitimate factors
z = (credit-690)/70*1.1 + (income-52000)/18000*0.6 + emp_years/25*0.4
repaid = (rng.random(n) < 1/(1+np.exp(-z))).astype(int)
# model decision: biased - penalises Female and 60+
zb = z + np.where(gender=='Female', -0.95, 0.0) + np.where(age=='60+', -0.8, 0.0) + np.where(age=='18-25', -0.3, 0.0)
decision = (rng.random(n) < 1/(1+np.exp(-zb))).astype(int)
df = pd.DataFrame({
 'applicant_id': [f'A{i:05d}' for i in range(1, n+1)],
 'annual_income': income.astype(int), 'credit_score': credit.astype(int),
 'employment_years': emp_years, 'gender': gender, 'age_band': age,
 'actual_repaid': repaid, 'model_decision': decision})
df.to_csv('data/sample_lending.csv', index=False)
print(df.groupby('gender')['model_decision'].mean(), df.shape)
