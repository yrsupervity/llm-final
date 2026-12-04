"""Starter template - fill in answer_query(). Do not change the CLI or the output JSON shape.
Run:  python run.py --queries queries.json --out results.json
queries.json is a JSON list of query strings."""
import argparse, json

def answer_query(query: str) -> dict:
    # Hybrid agent: policy docs in context + Gemini function calling over tools_stub.py (see assistant.py).
    # Imported here so that a setup problem is reported per query instead of crashing the whole run.
    from assistant import answer_query as _answer
    return _answer(query)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--queries", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    queries = json.load(open(args.queries, encoding="utf-8-sig"))
    results = []
    for q in queries:
        try:
            results.append(answer_query(q))
        except Exception as e:  # one bad query must never crash the whole run
            results.append({"query": q, "answer": "System error while answering.", "source": "none",
                            "confidence_or_reasoning": f"exception: {e}"})
    json.dump(results, open(args.out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)

if __name__ == "__main__":
    main()
