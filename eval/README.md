# eval/

Test sets with gold answers. `python main.py new` creates an empty `<name>_testset.csv` with the right columns;
`python main.py testset --n 15` drafts rows with Gemini. **Always check the gold answers by hand.**

| mode | columns |
|---|---|
| rag | `question, expected_answer, expected_source` (source = part of the file name) |
| agent | `question, expected_answer, expected_tool` (+ `gold_sql` when drafted) |
| extract | `<id>, <text>, <field1>, <field2>…` (gold labels under the field names) |
