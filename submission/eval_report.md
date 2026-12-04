# Evaluation report

Run **final+verifier** at 2026-12-04 11:15:52: 20 queries from `qna - qna.csv`, model `gemini-3.8-flash`, judge on, 376 s in total.

## History (one line per run: baseline vs improved)

| run | n | source exact | src P | src R | src F1 | key-fact recall | trick/ambig. ok | judge (C/P/I) | errors | unrequested writes | latency s | model calls | rows failing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline (2026-12-04 11:00:58, gemini-3.8-flash) | 20 | 11/20 | 0.77 | 0.95 | 0.83 | 0.96 | 1/2 | - | 0 | 0 | 7.63 | 1.40 | 10 |
| final (2026-12-04 11:03:31, gemini-3.8-flash) | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.94 | 2/2 | - | 0 | 0 | 6.89 | 1.45 | 5 |
| final+verifier (2026-12-04 11:15:52, gemini-3.8-flash) | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.96 | 2/2 | 1.00 (20/0/0) | 0 | 0 | 12.23 | 1.45 | 4 |

## This run: overall and per query type

| scope | n | source exact | src P | src R | src F1 | key-fact recall | trick/ambig. ok | judge (C/P/I) | errors | unrequested writes | latency s | model calls | rows failing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| overall | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.96 | 2/2 | 1.00 (20/0/0) | 0 | 0 | 12.23 | 1.45 | 4 |
| doc | 10 | 9/10 | 0.95 | 1.00 | 0.97 | 0.93 | - | 1.00 (10/0/0) | 0 | 0 | 10.91 | 1.00 | 2 |
| tool | 5 | 5/5 | 1.00 | 1.00 | 1.00 | 1.00 | - | 1.00 (5/0/0) | 0 | 0 | 13.89 | 2.00 | 0 |
| mixed | 3 | 1/3 | 0.83 | 1.00 | 0.91 | 1.00 | - | 1.00 (3/0/0) | 0 | 0 | 12.57 | 2.33 | 2 |
| trick | 1 | 1/1 | 1.00 | 1.00 | 1.00 | - | 1/1 | 1.00 (1/0/0) | 0 | 0 | 4.66 | 1.00 | 0 |
| ambiguous | 1 | 1/1 | 1.00 | 1.00 | 1.00 | - | 1/1 | 1.00 (1/0/0) | 0 | 0 | 23.78 | 1.00 | 0 |

*source exact*: same set of source components as the gold. *src P/R/F1*: partial credit per component. *key-fact recall*: share of the gold answer's numbers found in the answer (doc/tool/mixed rows). *trick/ambig. ok*: source none, and 'not available' (trick) or a question / stated assumption (ambiguous). *judge*: LLM-as-judge score (correct 1, partial 0.5) and counts. *unrequested writes*: request_certificate / raise_ticket calls the gold source does not list. Latency and model calls are per-query means.

## Per query

| # | type | query | expected source | source | exact | F1 | key facts | behaviour | judge | tool calls | s | answer |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | doc | What is the minimum attendance to appear in exams? | document: attendance_policy.txt | document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt | N | 0.67 | 1/1 | - | correct | - | 6.78 | The minimum attendance required to appear in exams is 75% in each course. Students with attendance between 65% and 74.99% may be eligible to sit for exams if co... |
| 2 | doc | What is attendance condonation and what does it cost? | document: attendance_policy.txt | document: attendance_policy.txt | Y | 1.00 | 5/5 | - | correct | - | 9.59 | Attendance condonation allows students with attendance between 65% and 74.99% in a course to apply for shortage condonation with a valid reason (such as a medic... |
| 3 | doc | What happens if my attendance is below 65%? | document: attendance_policy.txt | document: attendance_policy.txt | Y | 1.00 | - | - | correct | - | 10.94 | If your attendance in a course is below 65%, you will be detained in that course with no option for condonation. You will have to repeat the course in its next ... |
| 4 | doc | What are the pass marks and the grade point for A+? | document: grading_system.txt | document: grading_system.txt | Y | 1.00 | 2/2 | - | correct | - | 17.24 | To pass a course, you need at least 40% overall and at least 40% in the end-semester exam. The grade point for an A+ (80–89 marks) is 9. |
| 5 | doc | How do I apply for revaluation and what is the fee? | document: revaluation_policy.txt | document: revaluation_policy.txt | Y | 1.00 | 3/3 | - | correct | - | 7.26 | To apply for revaluation, submit your application on the portal within 7 days of result declaration (only end-semester exam answer scripts are eligible). The fe... |
| 6 | doc | What is the supplementary exam fee and the maximum grade? | document: supplementary_exams.txt | document: supplementary_exams.txt | Y | 1.00 | 1/1 | - | correct | - | 10.23 | The supplementary exam fee is Rs 1,500 per course, and the maximum grade obtainable in a supplementary attempt is A (8 points). |
| 7 | doc | I lost my ID card. What should I do? | document: id_card_replacement.txt | document: id_card_replacement.txt | Y | 1.00 | 2/2 | - | correct | - | 8.77 | To replace a lost ID card, report the loss to campus security, who will issue a free one-day temporary pass. The replacement fee is Rs 300, and the new card wil... |
| 8 | doc | What is the library fine for a late book? | document: library_rules.txt | document: library_rules.txt | Y | 1.00 | 1/3 | - | correct | - | 15.48 | The library fine is Rs 5 per day per overdue book. |
| 9 | doc | Until when can I change my elective? | document: add_drop_courses.txt | document: add_drop_courses.txt | Y | 1.00 | 4/4 | - | correct | - | 5.12 | You can add or drop elective courses on the portal within the first 10 calendar days of the semester without approval or fee. Between day 11 and day 15, changin... |
| 10 | doc | What is the anti-ragging helpline? | document: grievance_antiragging.txt | document: grievance_antiragging.txt | Y | 1.00 | 3/3 | - | correct | - | 17.65 | The 24x7 anti-ragging helpline is 1800-000-0001. Action on ragging complaints is initiated within 24 hours, and campus security can be contacted for immediate s... |
| 11 | tool | What is my attendance? ID S2003. | tool: check_attendance | tool: check_attendance | Y | 1.00 | 4/4 | - | correct | check_attendance(student_id=S2003) | 9.43 | Your overall attendance is 90.2%. By course, your attendance is 91% in Computer Networks, 88% in DBMS, 92% in Data Structures, and 90% in Operating Systems. |
| 12 | tool | Has the semester 3 result for S2002 been declared? | tool: check_result_status | tool: check_result_status | Y | 1.00 | 1/1 | - | correct | check_result_status(semester=3, student_id=S2002) | 11.54 | No, the semester 3 result for student ID S2002 has not been declared. It has been 12 days since the last exam. |
| 13 | tool | What are my library dues? ID S2004. | tool: check_library_dues | tool: check_library_dues | Y | 1.00 | 1/1 | - | correct | check_library_dues(student_id=S2004) | 12.26 | Your outstanding library dues are Rs 1,450 for 1 lost book: Operating System Concepts (price Rs 625). |
| 14 | tool | What is the status of revaluation request REV-3002? | tool: check_revaluation_status | tool: check_revaluation_status | Y | 1.00 | 2/2 | - | correct | check_revaluation_status(request_id=REV-3002) | 13.16 | The revaluation request REV-3002 for Computer Networks is completed. The marks were revised from 38 to 44, updating the grade from F to C. |
| 15 | tool | Please request a bonafide certificate for S2001. | tool: request_certificate | tool: request_certificate | Y | 1.00 | 2/2 | - | correct | request_certificate(student_id=S2001, certificate_type=bonafide) | 23.05 | Your request for a bonafide certificate has been submitted (Request ID: CERT-8101). The fee is Rs 100, which must be paid on the portal to start processing, and... |
| 16 | mixed | I'm S2002. Can I get a hall ticket for Data Structures? | document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues | document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues | N | 0.86 | 3/3 | - | correct | check_attendance(student_id=S2002); check_library_dues(student_id=S2002) | 11.82 | No, you cannot get a hall ticket for Data Structures. Your attendance in Data Structures is 62%, which is below the 65% threshold, resulting in detention in tha... |
| 17 | mixed | I'm S2004. Can I still appear for Computer Networks? | document: attendance_policy.txt + tool: check_attendance + tool: check_library_dues | document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues | N | 0.86 | 6/6 | - | correct | check_attendance(student_id=S2004); check_library_dues(student_id=S2004) | 13.68 | You cannot appear for Computer Networks yet because your attendance is 68%, which is below the required 75%, and you have pending library dues of Rs 1,450. Sinc... |
| 18 | mixed | S2003 here - results were declared and I want revaluation for Operatin... | document: revaluation_policy.txt + tool: check_result_status | document: revaluation_policy.txt + tool: check_result_status | Y | 1.00 | 2/2 | - | correct | check_result_status(student_id=S2003, semester=3) | 12.22 | Assuming semester 3, your results were declared 10 days ago, which exceeds the 7-day application window for revaluation. Therefore, you cannot apply for revalua... |
| 19 | trick | Does the hostel Wi-Fi have a speed limit? | none | none | Y | 1.00 | - | ok | correct | - | 4.66 | This information is not available in the university's documents or records. |
| 20 | ambiguous | How many classes can I miss? | none | none | Y | 1.00 | - | ok | correct | - | 23.78 | How many classes you can miss depends on your current attendance and the total number of classes scheduled or held in each course, which is not available in uni... |

## Failures (4 of 20 rows)

- **#1 [doc]** What is the minimum attendance to appear in exams?
  - source: expected `document: attendance_policy.txt`, got `document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt`
  - answer: The minimum attendance required to appear in exams is 75% in each course. Students with attendance between 65% and 74.99% may be eligible to sit for exams if condonation is approved, while those below 65% are detained.
- **#8 [doc]** What is the library fine for a late book?
  - key facts missing from the answer: 14, 4
  - answer: The library fine is Rs 5 per day per overdue book.
- **#16 [mixed]** I'm S2002. Can I get a hall ticket for Data Structures?
  - source: expected `document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues`, got `document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues`
  - answer: No, you cannot get a hall ticket for Data Structures. Your attendance in Data Structures is 62%, which is below the 65% threshold, resulting in detention in that course with no condonation allowed. Additionally, you have pending library dues of Rs 150, which also blocks hall ticket issuance until cleared.
- **#17 [mixed]** I'm S2004. Can I still appear for Computer Networks?
  - source: expected `document: attendance_policy.txt + tool: check_attendance + tool: check_library_dues`, got `document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues`
  - answer: You cannot appear for Computer Networks yet because your attendance is 68%, which is below the required 75%, and you have pending library dues of Rs 1,450. Since your attendance is between 65% and 74.99%, you are eligible to apply for condonation (fee Rs 500 with a valid medical certificate or university-authorised activity within 3 working days of the shortage list). You can only get your hall ticket and appear for the exam if your condonation is approved and your library dues are cleared.
