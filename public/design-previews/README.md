# St Francis TVET report & electronic-signature design preview

**Isolated design branch only. Not deployed to the school's production report system.**

PDF: `public/design-previews/StFrancis_TVET_Report_Design_DEMO.pdf`

## Data provenance
- School name, official crest, navy brand color, motto and TVET programme names were read from the tenant's published school profile and assigned class catalogue on 2026-12-05.
- Learner name, module titles/codes, attendance, competence decisions, remarks and handwriting are invented design examples.
- The report is **not** a national examination certificate or an issued trainee record.
- The example handwriting is not a real teacher's e-signature.

## Proposed production e-sign workflow
1. After school staff verification and authorized teacher onboarding, capture a teacher-drawn or uploaded signature in their profile. Never take a signature from unverified public self-registration.
2. Save the signature encrypted in private tenant-specific storage; allow replace or revoke with a logged event.
3. Show report preview and **Sign Report** only to the assigned teacher; require a fresh confirmation of identity and an explicit consent statement.
4. On the server, confirm tenant/class ownership, verified role, report revision, complete assessments and current workflow status. The client cannot merely set a boolean.
5. Bind the signature event to the exact canonicalized report version hash, teacher identity, school ID, UTC timestamp, method, and status.
6. Save an append-only audit event. Any report edit after signing invalidates its earlier signature and requires a new review and sign.
7. Headteacher/authorized approver provides a separate approval/signature event. Only publish the final PDF once required sign-offs exist.
8. The printed PDF includes the approved signature images, signer name/role/date, report reference and QR verification URL or verification code. Public verification must not disclose the child's grades or private information.
9. Guardians and students see only approved reports to which they are authorized; PDF downloads must be protected.
10. Automated tests: cross-school denial, unassigned teacher denial, replay prevention, stale-revision rejection, pending vs signed, revocation, role conflicts, duplicate events, exported PDF consistency and mobile signature-pad accessibility.

## TVET assessment warning
Do not apply general secondary's 25/25/50 weighting automatically to Level 3–5 TVET modules. The Rwanda TVET Board CBTA implementation framework describes module-based formative, summative/integrated and comprehensive assessment and trainee assessment reports. School-approved programme criteria must determine calculations and competence decisions.

Official reference: https://www.rtb.gov.rw/fileadmin/user_upload/RTB/Publications/CBT_CBA_Frameworks/2._TVET_CBTA_Implementation_Framework_FINAL.pdf
