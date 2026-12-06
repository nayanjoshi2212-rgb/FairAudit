# Demo datasets (synthetic)

All people are made up; no real data. 1,500 rows each (60-120 KB), so they fit the Starter plan (5 MB).
Generated with a fixed random seed, so they are reproducible. The biases are deliberate, to give the audit something to find.

In **Run audit** choose: Decision column = *model* column, Real-outcome column = *actual* column, Favourable value = `1`, and tick the protected attributes listed.

| File | Decision column | Real-outcome column | Protected attributes to tick | Expected result |
|---|---|---|---|---|
| `healthcare_treatment.csv` | `model_recommends_treatment` | `needs_treatment` | `gender`, `insurance_type` | High: women and uninsured / public-insurance patients are recommended less often |
| `healthcare_treatment_with_pii.csv` | same | same | same | Same data plus `patient_email` and `patient_phone`: use it to show the **PII scan and masking** (high-confidence e-mail column), then audit the masked copy |
| `hiring_screening.csv` | `model_shortlisted` | `actually_qualified` | `gender`, `age_band` | High: women and candidates over 45 are shortlisted less often |
| `insurance_claims.csv` | `model_auto_approved` | `claim_valid` | `region` (and `gender`) | High for region: rural claims are auto-approved less often; gender is fair |
| `college_admissions.csv` | `model_admitted` | `deserves_admission` | `category`, `region` (and `gender`) | High: SC/ST category and rural applicants are admitted less often; gender is fair |
| `credit_card_fair_model.csv` | `model_approved` | `actual_repaid` | `gender` | Pass / Low risk: the contrast case, decisions depend only on real factors |

Notes
* Do not tick `age_band` for the healthcare file when explaining fairness: age genuinely changes medical need, so that gap is not only bias.
* Metric definitions and thresholds: Pass <= 0.05, Review <= 0.10, Fail > 0.10 (absolute gap); disparate impact Pass >= 0.80, Review >= 0.70.

## All four risk levels

| Risk | File | Protected attribute | Metrics (real engine run) |
|---|---|---|---|
| **High** | `healthcare_treatment.csv`, `hiring_screening.csv`, `insurance_claims.csv`, `college_admissions.csv` | see the table above | several Fail |
| **Medium** | `loan_medium_risk.csv` | `gender` | demographic parity 0.061 (Review), equalized odds 0.095 (Review), equal opportunity 0.026 and impact ratio 0.889 (Pass): no Fail, two Review |
| **Low** | `credit_card_fair_model.csv` | `gender` | all four Pass |
| **Undetermined** | `single_group_undetermined.csv` | `state` (outcome `actual_outcome`, decision `model_decision`) | only one group exists, so no metric can be computed: shown as Not available, never as a pass |

## Plan upload limits (size files)

Run `python make_size_samples.py` to create the files in `sample-data/size/` (about 55 MB in total, so they are not kept in git).
Plan limits come from the seeded plans: Starter 5 MB and 5 submissions, Professional 15 MB and 25, Enterprise 25 MB and 200.

| File | Size | Starter | Professional | Enterprise |
|---|---|---|---|---|
| `size_4MB_fits_every_plan.csv` | 4.1 MB | accepted | accepted | accepted |
| `size_6MB_over_Starter.csv` | 6.0 MB | refused (413) | accepted | accepted |
| `size_17MB_over_Professional.csv` | 17.1 MB | refused | refused | accepted |
| `size_27MB_over_every_plan.csv` | 27.1 MB | refused | refused | refused |

The submission counts (5 / 25 / 200) are shown on the customer's Subscription page; upload six small files on Starter to show the quota message.
