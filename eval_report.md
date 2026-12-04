# Evaluation report

Run **agentic** at 2026-12-04 11:54:13: 20 queries from `qna - qna.csv`, model `gemini-3.8-flash`, judge on, 269 s in total.

## History (one line per run: baseline vs improved)

| run | n | source exact | src P | src R | src F1 | key-fact recall | trick/ambig. ok | judge (C/P/I) | errors | unrequested writes | latency s | model calls | rows failing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline (2026-12-04 11:00:58, gemini-3.8-flash) | 20 | 11/20 | 0.77 | 0.95 | 0.83 | 0.96 | 1/2 | - | 0 | 0 | 7.63 | 1.40 | 10 |
| final (2026-12-04 11:03:31, gemini-3.8-flash) | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.94 | 2/2 | - | 0 | 0 | 6.89 | 1.45 | 5 |
| final+verifier (2026-12-04 11:15:52, gemini-3.8-flash) | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.96 | 2/2 | 1.00 (20/0/0) | 0 | 0 | 12.23 | 1.45 | 4 |
| agentic (2026-12-04 11:54:13, gemini-3.8-flash) | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.96 | 2/2 | 0.95 (19/0/1) | 0 | 0 | 8.48 | 1.45 | 5 |

## This run: overall and per query type

| scope | n | source exact | src P | src R | src F1 | key-fact recall | trick/ambig. ok | judge (C/P/I) | errors | unrequested writes | latency s | model calls | rows failing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| overall | 20 | 17/20 | 0.95 | 1.00 | 0.97 | 0.96 | 2/2 | 0.95 (19/0/1) | 0 | 0 | 8.48 | 1.45 | 5 |
| doc | 10 | 9/10 | 0.95 | 1.00 | 0.97 | 0.93 | - | 0.90 (9/0/1) | 0 | 0 | 7.35 | 1.00 | 3 |
| tool | 5 | 5/5 | 1.00 | 1.00 | 1.00 | 1.00 | - | 1.00 (5/0/0) | 0 | 0 | 8.56 | 2.00 | 0 |
| mixed | 3 | 1/3 | 0.83 | 1.00 | 0.91 | 1.00 | - | 1.00 (3/0/0) | 0 | 0 | 15.03 | 2.33 | 2 |
| trick | 1 | 1/1 | 1.00 | 1.00 | 1.00 | - | 1/1 | 1.00 (1/0/0) | 0 | 0 | 4.64 | 1.00 | 0 |
| ambiguous | 1 | 1/1 | 1.00 | 1.00 | 1.00 | - | 1/1 | 1.00 (1/0/0) | 0 | 0 | 3.58 | 1.00 | 0 |

*source exact*: same set of source components as the gold. *src P/R/F1*: partial credit per component. *key-fact recall*: share of the gold answer's numbers found in the answer (doc/tool/mixed rows). *trick/ambig. ok*: source none, and 'not available' (trick) or a question / stated assumption (ambiguous). *judge*: LLM-as-judge score (correct 1, partial 0.5) and counts. *unrequested writes*: request_certificate / raise_ticket calls the gold source does not list. Latency and model calls are per-query means.

## Per query

| # | type | query | expected source | source | exact | F1 | key facts | behaviour | judge | tool calls | s | answer |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | doc | What is the minimum attendance to appear in exams? | document: attendance_policy.txt | document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt | N | 0.67 | 1/1 | - | correct | - | 13.74 | The minimum attendance required to appear in an exam is 75% in each course. Students with attendance between 65% and 74.99% may be eligible to sit for the exam ... |
| 2 | doc | What is attendance condonation and what does it cost? | document: attendance_policy.txt | document: attendance_policy.txt | Y | 1.00 | 5/5 | - | correct | - | 5.37 | Attendance condonation allows a student with an attendance shortage between 65% and 74.99% in a course to be excused for valid reasons, such as a medical certif... |
| 3 | doc | What happens if my attendance is below 65%? | document: attendance_policy.txt | document: attendance_policy.txt | Y | 1.00 | - | - | correct | - | 15.86 | If your attendance falls below 65% in a course, you are detained in that course with no option for condonation. You will be required to repeat the course in its... |
| 4 | doc | What are the pass marks and the grade point for A+? | document: grading_system.txt | document: grading_system.txt | Y | 1.00 | 2/2 | - | correct | - | 5.47 | To pass a course, you need at least 40% overall and at least 40% in the end-semester exam (out of 60 marks). The grade point for an A+ grade (80–89 marks) is 9 ... |
| 5 | doc | How do I apply for revaluation and what is the fee? | document: revaluation_policy.txt | document: revaluation_policy.txt | Y | 1.00 | 3/3 | - | incorrect | - | 4.39 | To apply for revaluation, submit an application on the student portal within 7 days of result declaration. The fee is Rs 1,000 per course (or Rs 500 per course ... |
| 6 | doc | What is the supplementary exam fee and the maximum grade? | document: supplementary_exams.txt | document: supplementary_exams.txt | Y | 1.00 | 1/1 | - | correct | - | 6.79 | The supplementary exam fee is Rs 1,500 per course, and the maximum grade obtainable in a supplementary attempt is A (8 points). |
| 7 | doc | I lost my ID card. What should I do? | document: id_card_replacement.txt | document: id_card_replacement.txt | Y | 1.00 | 2/2 | - | correct | - | 5.37 | If you have lost your ID card, report the loss to campus security, where you can get a free one-day temporary pass. The replacement fee for a lost ID card is Rs... |
| 8 | doc | What is the library fine for a late book? | document: library_rules.txt | document: library_rules.txt | Y | 1.00 | 1/3 | - | correct | - | 4.96 | The library fine for an overdue book is Rs 5 per day per book. |
| 9 | doc | Until when can I change my elective? | document: add_drop_courses.txt | document: add_drop_courses.txt | Y | 1.00 | 4/4 | - | correct | - | 6.04 | You can add or drop an elective course on the student portal within the first 10 calendar days of the semester without a fee. Between day 11 and day 15, changin... |
| 10 | doc | What is the anti-ragging helpline? | document: grievance_antiragging.txt | document: grievance_antiragging.txt | Y | 1.00 | 3/3 | - | correct | - | 5.5 | The 24x7 anti-ragging helpline is 1800-000-0001. Action on complaints is initiated within 24 hours, and you can contact campus security for immediate safety. |
| 11 | tool | What is my attendance? ID S2003. | tool: check_attendance | tool: check_attendance | Y | 1.00 | 4/4 | - | correct | check_attendance(student_id=S2003) | 7.75 | Your overall attendance is 90.2%. By course, your attendance is: - Data Structures: 92% - Computer Networks: 91% - Operating Systems: 90% - DBMS: 88% |
| 12 | tool | Has the semester 3 result for S2002 been declared? | tool: check_result_status | tool: check_result_status | Y | 1.00 | 1/1 | - | correct | check_result_status(semester=3, student_id=S2002) | 6.79 | No, the Semester 3 results for student ID S2002 have not been declared yet. It has been 12 days since the last exam. |
| 13 | tool | What are my library dues? ID S2004. | tool: check_library_dues | tool: check_library_dues | Y | 1.00 | 1/1 | - | correct | check_library_dues(student_id=S2004) | 8.34 | Your outstanding library dues are Rs 1,450 for 1 lost book: Operating System Concepts (price Rs 625). |
| 14 | tool | What is the status of revaluation request REV-3002? | tool: check_revaluation_status | tool: check_revaluation_status | Y | 1.00 | 2/2 | - | correct | check_revaluation_status(request_id=REV-3002) | 11.59 | The revaluation request REV-3002 for Computer Networks is completed. The marks were revised from 38 to 44, updating the grade from F to C. |
| 15 | tool | Please request a bonafide certificate for S2001. | tool: request_certificate | tool: request_certificate | Y | 1.00 | 2/2 | - | correct | request_certificate(certificate_type=bonafide, student_id=S2001) | 8.32 | Your request for a bonafide certificate has been submitted (Request ID: CERT-8101). The fee is Rs 100, and processing takes 2 working days once the fee is paid ... |
| 16 | mixed | I'm S2002. Can I get a hall ticket for Data Structures? | document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues | document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues | N | 0.86 | 3/3 | - | correct | check_attendance(student_id=S2002); check_library_dues(student_id=S2002) | 12.72 | No, you cannot get a hall ticket for Data Structures. Your attendance in Data Structures is 62%, which is below the 65% threshold, resulting in detention for th... |
| 17 | mixed | I'm S2004. Can I still appear for Computer Networks? | document: attendance_policy.txt + tool: check_attendance + tool: check_library_dues | document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues | N | 0.86 | 6/6 | - | correct | check_attendance(student_id=S2004); check_library_dues(student_id=S2004) | 21.39 | You are currently not eligible to appear for Computer Networks because your attendance is 68% (below the mandatory 75%) and you have outstanding library dues of... |
| 18 | mixed | S2003 here - results were declared and I want revaluation for Operatin... | document: revaluation_policy.txt + tool: check_result_status | document: revaluation_policy.txt + tool: check_result_status | Y | 1.00 | 2/2 | - | correct | check_result_status(student_id=S2003, semester=3) | 10.98 | You are not eligible to apply for revaluation for Operating Systems. Results for Semester 3 were declared 10 days ago, which exceeds the 7-day application windo... |
| 19 | trick | Does the hostel Wi-Fi have a speed limit? | none | none | Y | 1.00 | - | ok | correct | - | 4.64 | This information is not available in the university's documents or records. |
| 20 | ambiguous | How many classes can I miss? | none | none | Y | 1.00 | - | ok | correct | - | 3.58 | Could you please provide your student ID and the total number of classes scheduled or held for each course? Attendance rules require maintaining at least 75% at... |

## Failures (5 of 20 rows)

- **#1 [doc]** What is the minimum attendance to appear in exams?
  - source: expected `document: attendance_policy.txt`, got `document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt`
  - answer: The minimum attendance required to appear in an exam is 75% in each course. Students with attendance between 65% and 74.99% may be eligible to sit for the exam if attendance shortage condonation is approved.
- **#5 [doc]** How do I apply for revaluation and what is the fee?
  - judge: incorrect - While the answer contains the key facts from the reference, it invents external facts not found in the reference, such as the fee being refunded if the grade improves and eligibility restrictions.
  - answer: To apply for revaluation, submit an application on the student portal within 7 days of result declaration. The fee is Rs 1,000 per course (or Rs 500 per course if requesting a photocopy of the answer script). Note that only end-semester exam answer scripts are eligible for revaluation, and the fee is refunded if your grade improves.
- **#8 [doc]** What is the library fine for a late book?
  - key facts missing from the answer: 14, 4
  - answer: The library fine for an overdue book is Rs 5 per day per book.
- **#16 [mixed]** I'm S2002. Can I get a hall ticket for Data Structures?
  - source: expected `document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues`, got `document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues`
  - answer: No, you cannot get a hall ticket for Data Structures. Your attendance in Data Structures is 62%, which is below the 65% threshold, resulting in detention for this course with no option for condonation. Additionally, you have outstanding library dues of Rs 150, which also block hall ticket issuance until cleared (pending university fees must also be clear).
- **#17 [mixed]** I'm S2004. Can I still appear for Computer Networks?
  - source: expected `document: attendance_policy.txt + tool: check_attendance + tool: check_library_dues`, got `document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues`
  - answer: You are currently not eligible to appear for Computer Networks because your attendance is 68% (below the mandatory 75%) and you have outstanding library dues of Rs 1,450. Since your attendance is within the 65%–74.99% condonation band, you can qualify if you obtain an approved condonation (fee Rs 500, applied within 3 working days of the shortage list with a valid reason) and clear your library dues. Additionally, hall ticket issuance requires having no pending university fees, which cannot be verified from available records.
