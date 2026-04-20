# CandyAssist — RAG-Powered SAP BTP Assistant

## Application Details

| | |
|---|---|
| **Generation Date and Time** | Thu Apr 16 2026 05:05:23 GMT+0000 (Coordinated Universal Time) |
| **App Generator** | SAP Fiori Application Generator |
| **App Generator Version** | 1.22.0 |
| **Generation Platform** | SAP Business Application Studio |
| **Template Used** | Basic V4 |
| **Service Type** | Local CAP |
| **Service URL** | http://localhost:4004/odata/v4/catalog/ |
| **Module Name** | streamingaichatappui |
| **Application Title** | CandyAssist |
| **Namespace** | com.candy.app |
| **UI5 Theme** | sap_horizon |
| **UI5 Version** | 1.146.0 |
| **Enable TypeScript** | False |
| **Add Eslint configuration** | True — see [eslint rules](https://www.npmjs.com/package/@sap-ux/eslint-plugin-fiori-tools#rules) |

---

## Deployed Application

**Live URL:**
[https://3da981b6trial.launchpad.cfapps.us10.hana.ondemand.com/19b0b4bf-c02a-40c1-b386-a1d40085dae9.ChatAppRouter.comcandyappstreamingaichatappui-0.0.1/index.html](https://3da981b6trial.launchpad.cfapps.us10.hana.ondemand.com/19b0b4bf-c02a-40c1-b386-a1d40085dae9.ChatAppRouter.comcandyappstreamingaichatappui-0.0.1/index.html)

---

## Running Locally

This app was generated using the SAP Fiori tools App Generator. To run it locally, start your CAP project and navigate to:

```
http://localhost:4004/streamingaichatappui/webapp/index.html
```

**Prerequisites:** Active Node.js LTS version and associated supported npm version. See [nodejs.org](https://nodejs.org).

---

## What is RAG, and why does it matter?

CandyAssist is a Retrieval-Augmented Generation (RAG) chatbot. A plain LLM answers from its training data alone — it may not know your organisation's specific SAP configuration, and it can "hallucinate" plausible-sounding but wrong answers.

RAG fixes both problems by giving the model a fact-sheet at inference time. Before the LLM sees the user's question, the system retrieves the most relevant documents from a private knowledge base and injects them directly into the system prompt. The model is then instructed to answer *only* from that context:

- **Answers are grounded** in your own content, not general internet knowledge.
- **Hallucination is constrained** — the model must admit it cannot answer if the context does not support a response.
- **The knowledge base can be updated** without retraining the model.

### With vs. without context

| Scenario | What the model sees | Likely outcome |
|---|---|---|
| **Without RAG** | Only the question | Generic or hallucinated steps that may not match your BTP tenant |
| **With RAG** | Question + your internal article on BTP destinations | Accurate, step-by-step answer drawn from your own documentation |

The system prompt explicitly states: *"If the answer cannot be found within the provided context, you must state: 'I cannot answer this based on the provided context.'"* This is the primary safety mechanism against hallucination.

---

## Architecture Overview

The system has two distinct pipelines.

### 1. Indexing pipeline (run once)

Triggered by calling the `/embedding` function endpoint.

```
KnowledgeArticle table
        │
        ▼
CountVectorizer.fitTransform()
  • Tokenise all article content
  • Remove English stop words
  • Count term frequencies
  • Select top 1536 features
        │
        ├──▶  tags column (REAL_VECTOR[1536]) — saved per article
        └──▶  Vocabulary table (word → vector index) — saved globally
```

The vocabulary is persisted separately because the query pipeline needs to project new user queries into the **same vector space** as the indexed articles, even across server restarts.

### 2. Query pipeline (every chat message)

```
User message
        │
        ▼
CountVectorizer.transform(savedVocab)
  • Project query into the indexed vocabulary space
        │
        ▼
COSINE_SIMILARITY(tags, queryVector)  ← SAP HANA vector function
  • Ranked similarity against all article vectors
  • Returns top 3 articles
        │
        ▼
System prompt assembly
  • Inject retrieved article text as context
  • Inject last 5 conversation messages as history
        │
        ▼
Groq LLM (gpt-oss-20b)
  • Generates HTML-formatted response
        │
        ▼
Response saved to Message table (with tokenCount + usedContext)
```

---

## How Retrieval Improves Answer Quality

**Grounding.** Retrieved articles give the model specific, verified facts. Without them the model relies on pre-training data that may be months or years out of date and contains no knowledge of your private BTP configuration.

**Reduced hallucination.** The "use ONLY the provided context" instruction acts as a guardrail. A well-aligned model will prefer to say it cannot answer rather than invent one. This is not a perfect guarantee (see Limitations), but it is significantly better than a plain prompt with no context.

**Conversation coherence.** The last five messages from the `Message` table are included in every API call, giving the model conversational memory within a session. Without this, every follow-up question would be treated as a fresh, context-free request.

**Source transparency.** Every assistant message stores the `usedContext` JSON. The UI renders a "Sources used" expandable panel so users can inspect which articles informed the answer, making the system auditable.

---

## Limitations

**Sparse bag-of-words vectors are brittle.** `CountVectorizer` represents text as raw term counts. Synonyms are missed — a query for "cloud connector" will not match an article about "CC setup" unless the exact same words appear. Word order is lost entirely, and two sentences meaning the same thing but using different vocabulary score zero similarity.

**Fixed vocabulary after indexing.** If new articles are added after `/embedding` is called, they will not be indexed and will never appear in search results. There is no incremental indexing — the full `/embedding` call must be re-run.

**No ANN index on HANA vector search.** `COSINE_SIMILARITY` runs as a full table scan. This scales poorly beyond a few thousand articles. SAP HANA Cloud does support HNSW indexing for vector columns, which would be the correct next step for production scale.

**Context window capped at 3 articles.** If the answer spans more than 3 articles, the model may give an incomplete response. A smarter retrieval strategy would re-rank candidates and use a token budget to fit as many as possible.

**No query reformulation.** The raw user message is vectorised directly. A better approach pre-processes the query — expanding abbreviations, resolving pronouns from conversation history — before retrieval.

**Soft hallucination constraint only.** The "answer only from context" instruction is enforced by prompt engineering, not a hard technical guarantee. A sufficiently large or misaligned model may still generate content not supported by the retrieved articles.

---

## What I Would Improve with a Proper Vector Store

| Current | Improved |
|---|---|
| `CountVectorizer` (sparse, 1536-d) | Dense embeddings via OpenAI / SAP AI Core (768–3072-d) |
| Full table scan on every query | HNSW ANN index in HANA Cloud vector engine |
| Fixed vocabulary snapshot | Continuous ingestion with incremental re-embedding |
| Top-3 fixed cutoff | Token-budget-aware re-ranking (e.g. cross-encoder) |
| Single-turn retrieval | HyDE (Hypothetical Document Embeddings) or query rewriting |
| No chunk strategy | Sliding window chunking to handle long articles |
| Plain cosine search | Hybrid search (BM25 + dense) for better recall |

Dense embeddings would be the single biggest quality improvement. They capture that "BTP destination service" and "SAP connectivity" are related concepts, which the current bag-of-words model cannot do.

---

## Project Structure

```
├── db/
│   └── schema.cds                  # KnowledgeArticle, Conversation, Message, Vocabulary entities
├── srv/
│   ├── catalog-service.cds         # Service definition (actions: chat, search, embedding, createConversation)
│   └── catalog-service.js          # CountVectorizer + all action handlers
└── app/
    └── streamingaichatappui/
        ├── view/Main.view.xml       # SAP UI5 ToolPage layout
        └── controller/Main.controller.js  # Chat UI, message rendering, streaming effect
```

---

## Key Design Decisions

**Why store vocabulary separately?** The `CountVectorizer` vocabulary must be identical at index time and query time. Storing it in the `Vocabulary` table ensures queries are projected into exactly the same 1536-dimensional space as the stored article vectors, even across server restarts.

**Why HTML responses?** The system prompt instructs the LLM to produce HTML (`<strong>`, `<ul>`, `<pre>`, etc.) rather than Markdown. SAP UI5's `FormattedText` control renders HTML natively, giving rich formatting without a Markdown parser dependency.

**Why last-5-messages context?** Including the full conversation history would rapidly exhaust the LLM context window. Five messages is a pragmatic balance between coherence and token cost. A production system would use a sliding window or summarisation.

**Why the streaming effect?** The UI uses `setInterval` to reveal the assistant's response character-by-character after the full response has been received. This is a visual affordance — the actual API call is synchronous — that makes the experience feel more like a live stream.