# Viva notes: concepts you must be able to explain

Each answer is written so you can say it out loud in 30–60 seconds. "In our app" points to the file that shows it.

---

## 1. LLM fundamentals
**What is an LLM?** A transformer trained to predict the next token. Pre-training on huge text gives it general knowledge. Instruction tuning and RLHF make it follow instructions.

**Transformer / attention.** Every token builds a query, key and value vector. Attention = softmax(QKᵀ/√d)·V, so each token weighs every other token by relevance. Multi-head attention learns different relations in parallel. Decoder-only models (Gemini, GPT) use causal masking: a token can only see earlier tokens.

**Tokens and context window.** Text is split into sub-word tokens (~4 chars of English each). The context window is the maximum number of tokens the model can read at once (prompt + output). Cost and latency scale with tokens. *In our app:* token usage is tracked in `llm.USAGE` and shown on the Evaluation page.

**Temperature / top-p.** Temperature rescales the logits: low = deterministic, high = creative. Top-p samples from the smallest set of tokens whose probability adds up to p. *In our app:* the judge and extraction run at 0 on older models. Gemini 3 is left at its default of 1.0, as Google recommends, because lower values can cause looping.

**Thinking models.** Gemini 3 / 2.5 reason internally before answering. `thinking_level` (low/high) trades latency for reasoning depth.

**Hallucination.** Fluent but unsupported output. Mitigations: grounding (RAG), "say I don't know" rules, citations, tool use for facts, structured output, evaluating faithfulness.

## 2. Prompt engineering
- **Zero-shot / few-shot:** few-shot adds input→output examples that show format and label boundaries. *In our app:* `few_shot:` in the YAML → `extract.py`.
- **System prompt:** sets role, rules and tone, and persists across turns.
- **Chain-of-thought:** asking the model to reason step by step. Thinking models do this internally.
- **Structured output:** `response_mime_type=application/json` + `response_schema` = constrained decoding, so the model can only emit valid JSON for the schema.
- **Prompt injection:** malicious text in data trying to override instructions. Mitigations: keep data separate from instructions, use allow-listed tools, validate outputs (our sqlglot guard), least privilege.

## 3. Embeddings and vector search
**Embedding:** a dense vector that captures meaning, so similar texts end up close together. We use `gemini-embedding-001` with task types RETRIEVAL_DOCUMENT and RETRIEVAL_QUERY.

**Cosine similarity:** cos = a·b / (|a||b|). We L2-normalise once, so it becomes a dot product. *In our app:* `rag.Index.search` = `matrix @ query`.

**Vector databases (Chroma, FAISS, Pinecone):** store vectors plus metadata and use approximate nearest neighbour indexes (HNSW, IVF) for millions of vectors. With a few thousand chunks, exact brute force is fast and simpler, which is why we use NumPy.

**TF-IDF (our offline fallback):** sparse vectors that weight words by term frequency × inverse document frequency. They capture keywords, not meaning.

**BM25 / hybrid search:** keyword scoring combined with dense scores. It helps with exact terms like IDs and names. A good "future work" point.

## 4. RAG
**Why RAG?** It gives the model up-to-date and private knowledge without retraining, reduces hallucination, and allows citations.

**Pipeline:** load → clean → chunk → embed → index → (query) embed → retrieve top-k → build a grounded prompt → generate → cite.

**Chunking trade-off:** small chunks are precise but lose context; big chunks carry more context but add noise and tokens. Overlap stops facts at a boundary from being lost. *In our app:* paragraph-aware packing in `data.chunk_documents`.

**top-k:** more chunks raise recall but add noise and cost. Tune it with hit@k.

**Advanced:** re-ranking with a cross-encoder, query rewriting/HyDE, hybrid search, metadata filters, parent-child chunks, GraphRAG.

**RAG vs fine-tuning:** RAG adds *knowledge*; fine-tuning changes *behaviour, style or format*. Knowledge that changes often → RAG.

## 5. Fine-tuning (concept only: we chose not to)
- **Full fine-tuning:** update all weights. Expensive.
- **PEFT / LoRA:** freeze the base model and learn small low-rank matrices A·B added to the weight matrices (rank r ≪ d). This trains under 1% of the parameters. **QLoRA:** the same on a 4-bit quantised base model.
- **When:** a consistent format or style, domain language, a smaller or cheaper model, and thousands of labelled examples.
- **Why not in the exam:** needs labelled data, GPU time and hyper-parameter tuning, and is hard to evaluate in 2 hours. Few-shot + schema output gets most of the gain.
- **Others:** instruction tuning, RLHF (reward model + PPO), DPO (direct preference optimisation), distillation.

## 6. Agents and tool calling
**Agent:** an LLM in a loop that decides actions, uses tools, observes results, and stops when the goal is met.

**ReAct:** Reason → Act → Observe, repeated.

**Function calling:** we send JSON-schema tool declarations. The model returns `function_call {name, args}`. **Our code** runs the function and sends back a `function_response`. The model never executes anything itself. *In our app:* `agent.py` loop + `tools.py` registry.

**Safety:** allow-listed tools, argument validation, sqlglot AST check (one SELECT, no DDL/DML, auto LIMIT), max_steps, errors returned to the model so it can self-correct.

**Why tools for numbers?** LLMs are bad at arithmetic over large data. SQL is exact.

**Multi-agent:** several specialised agents (planner, researcher, critic) coordinated by an orchestrator. LangGraph models this as a state graph.

## 7. MCP (Model Context Protocol)
An open protocol (from Anthropic, now widely adopted) that standardises how AI apps connect to tools and data. An **MCP server** exposes *tools*, *resources* and *prompts*. An **MCP client** (inside the AI app) discovers and calls them over JSON-RPC (stdio or HTTP). Think of it as "USB-C for AI tools": write a tool once, use it from any MCP-capable client. **A2A** is the agent-to-agent counterpart.
*In our app:* `tools.REGISTRY` already holds name + description + JSON schema, which is exactly what an MCP server publishes, so wrapping it with the MCP Python SDK would be a small step.

## 8. Frameworks (know what they are, even if not used)
- **LangChain:** chains, retrievers, tool abstractions. **LangGraph:** stateful graphs for agents.
- **LlamaIndex:** data/RAG-focused indexing.
- **CrewAI / AutoGen:** multi-agent.
- **Why we used the raw SDK:** fewer layers, full control, and every line can be explained.

## 9. Evaluation
| Metric | Meaning |
|---|---|
| hit@k | share of questions where the correct document is in the top-k |
| MRR | mean of 1/rank of the first correct document |
| faithfulness | are the answer's claims supported by the retrieved context? (LLM judge) |
| correctness | does it match the gold answer? (LLM judge, 1–5) |
| token F1 | word-overlap F1 between answer and gold |
| numeric match | share of gold numbers present in the answer (agent) |
| tool accuracy | did the agent call the expected tool? |
| accuracy / precision / recall / F1 | classification. Precision = TP/(TP+FP), recall = TP/(TP+FN), F1 = harmonic mean. Macro = average over classes (treats rare classes equally) |
| confusion matrix | which classes get confused with which |
| latency p95 | 95% of requests are faster than this |

**LLM-as-judge:** a strong model scores outputs against a rubric. Pros: scalable, semantic. Cons: bias (verbosity, self-preference) and cost. Mitigate with a strict rubric, temperature 0, and spot-checking manually.
**RAGAS:** a library with standard RAG metrics (faithfulness, answer relevancy, context precision/recall).
**Eval-driven development:** baseline → change one thing → re-run → compare. *In our app:* run labels + the history chart.

## 10. System and engineering
- **SSE (Server-Sent Events):** one-way HTTP streaming from server to browser. We send tokens and trace events as `data: {...}` lines. Simpler than WebSockets when only the server pushes.
- **FastAPI + Pydantic:** typed request/response validation and auto docs at `/docs`.
- **Fallback model + retries:** resilience against rate limits (429) and outages.
- **Caching:** the embedding index is pickled to `.cache/`, keyed by a hash of the files and settings.
- **Parallelism:** batch and eval run 4 requests in parallel with a ThreadPoolExecutor (the work is I/O-bound).
- **Config-driven design:** one YAML switches the task, so the same code solves different problems.

## Likely questions, quick answers
- *Why this architecture?* → match the data (unstructured → RAG, tabular → agent + SQL, per-row labels → extraction).
- *How do you know it works?* → test set with gold answers, metrics, before/after runs, failure analysis.
- *How do you stop hallucination?* → grounding + citations + "I don't know" rule + faithfulness metric + tools for numbers.
- *What if the documents were 10× larger?* → FAISS/Chroma ANN index, hybrid search, re-ranker, batch embedding, caching.
- *What would you do with more time?* → hybrid retrieval + re-ranking, larger test set, human evaluation, guardrails, an MCP server for the tools.
