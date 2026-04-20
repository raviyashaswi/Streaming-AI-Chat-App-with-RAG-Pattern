const cds = require('@sap/cds');
const Groq = require("groq-sdk");
class CountVectorizer {
    constructor(options = {}) {
        this.maxFeatures = options.maxFeatures || null;
        const englishStopWords = ['i', 'me', 'my', 'myself', 'we', 'our', 'ours', 'ourselves', 'you', 'your', 'yours', 'yourself', 'yourselves', 'he', 'him', 'his', 'himself', 'she', 'her', 'hers', 'herself', 'it', 'its', 'itself', 'they', 'them', 'their', 'theirs', 'themselves', 'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did', 'doing', 'a', 'an', 'the', 'and', 'but', 'if', 'or', 'because', 'as', 'until', 'while', 'of', 'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'then', 'once'];
        this.stopWords = options.stopWords === 'english' ? new Set(englishStopWords) : new Set(options.stopWords || []);
        this.vocabulary = {};
        this.featureNames = [];
    }

    fitTransform(documents) {
        const docTokens = [];
        const termFrequencies = {};
        documents.forEach(doc => {
            const tokens = doc.toLowerCase().match(/\b[a-z_][a-z0-9_]*\b/g) || [];
            const filteredTokens = tokens.filter(t => !this.stopWords.has(t));
            docTokens.push(filteredTokens);
            filteredTokens.forEach(token => {
                termFrequencies[token] = (termFrequencies[token] || 0) + 1;
            });
        });

        let sortedTerms = Object.entries(termFrequencies).sort((a, b) => b[1] - a[1]);
        if (this.maxFeatures) {
            sortedTerms = sortedTerms.slice(0, this.maxFeatures);
        }

        this.featureNames = sortedTerms.map(t => t[0]);
        this.featureNames.forEach((term, idx) => {
            this.vocabulary[term] = idx;
        });

        const vectorLength = this.maxFeatures ? this.maxFeatures : this.featureNames.length;

        const vectors = docTokens.map(tokens => {
            const vec = new Array(vectorLength).fill(0);
            tokens.forEach(token => {
                if (this.vocabulary[token] !== undefined) {
                    vec[this.vocabulary[token]] += 1;
                }
            });
            return vec;
        });

        return vectors;
    }

    transform(documents) {
        const vectorLength = this.maxFeatures ? this.maxFeatures : Object.keys(this.vocabulary).length;
        return documents.map(doc => {
            const vec = new Array(vectorLength).fill(0);
            const tokens = doc.toLowerCase().match(/\b[a-z_][a-z0-9_]*\b/g) || [];
            tokens.forEach(token => {
                if (this.vocabulary[token] !== undefined) {
                    vec[this.vocabulary[token]] += 1;
                }
            });
            return vec;
        });
    }
}


class CatalogService extends cds.ApplicationService {
    init() {

        this.on('createConversation', async (req) => {
            const newId = cds.utils.uuid();
            const { title } = req.data;
            const newConv = { ID: newId, title: title || "New Chat" };
            await INSERT.into('com.candy.app.Conversation').entries(newConv);
            return newConv;
        });

        this.on('chat', async (req) => {
            const { conversationId, userMessage } = req.data;
            if (!conversationId || !userMessage) return req.error(400, "Missing conversationId or userMessage");
            await INSERT.into('com.candy.app.Message').entries({
                conversation_ID: conversationId,
                role: 'user',
                content: userMessage
            });
            const contextArticles = await this.send('search', { query: userMessage });
            let contextText = "No relevant context found.";
            let usedContextJSON = "[]";

            if (typeof contextArticles !== 'string' && contextArticles.length > 0) {
                const articles = typeof contextArticles === 'string' ? JSON.parse(contextArticles) : contextArticles;
                contextText = articles.map(a => `Title: ${a.title}\nCategory: ${a.category}\nContent: ${a.content}`).join('\n\n---\n\n');
                usedContextJSON = JSON.stringify(articles);
            }
            const systemPrompt = `You are a friendly and expert SAP BTP assistant. 

CRITICAL FORMATTING RULES:
You must format your ENTIRE response using standard HTML tags. DO NOT use Markdown under any circumstances (e.g., do not use **, *, #, or \`\`\`).
- Use <strong> for emphasis/bolding.
- Use <ul> and <li> for lists.
- Use <br/> for line breaks and paragraph spacing.
- Use <h3> or <h4> for headings.
- Use <pre style="background-color:#f3f4f6; padding:0.5rem; border-radius:4px; font-family:monospace;"><code> for code blocks.
- Use <a href="..." target="_blank"> for links.

BEHAVIORAL RULES:
1. If the user greets you, respond in a warm, friendly, and welcoming manner before addressing their query.
2. Use ONLY the provided context to answer the user's question. 
3. If the answer cannot be found within the provided context, you must explicitly and exactly state: "I cannot answer this based on the provided context." Do not hallucinate or rely on outside knowledge.

Context:
${contextText}`;
            const history = await SELECT.from('com.candy.app.Message')
                .where({ conversation_ID: conversationId })
                .orderBy`createdAt DESC`
                .limit(5);

            history.reverse();

            const apiMessages = history.map(msg => ({
                role: msg.role === 'user' ? 'user' : 'assistant',
                content: msg.content
            }));

            const groqMessagesPayload = [
                { role: "system", content: systemPrompt },
                ...apiMessages
            ];

            try {
                const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
                const aiResponse = await groq.chat.completions.create({
                    messages: groqMessagesPayload,
                    model: "openai/gpt-oss-20b",
                });

                const aiContent = aiResponse.choices[0].message.content;
                const tokensUsed = aiResponse.usage.total_tokens;

                const newAiMessage = {
                    conversation_ID: conversationId,
                    role: 'assistant',
                    content: aiContent,
                    tokenCount: tokensUsed,
                    usedContext: usedContextJSON
                };

                await INSERT.into('com.candy.app.Message').entries(newAiMessage);
                return newAiMessage;

            } catch (err) {
                const newAiMessage = {
                    conversation_ID: conversationId,
                    role: 'assistant',
                    content: "Failed to generate AI response.",
                    tokenCount: null,
                    usedContext: usedContextJSON
                };

                await INSERT.into('com.candy.app.Message').entries(newAiMessage);
                return newAiMessage;
            }
        });

        this.on("search", async (req) => {
            try {
                const { query } = req.data;
                if (!query) return "Please provide a query.";

                const savedVocab = await SELECT.from('com.candy.app.Vocabulary');
                if (!savedVocab || savedVocab.length === 0) {
                    return "Vocabulary is empty! Please run the embedding function first.";
                }

                const cv = new CountVectorizer({ maxFeatures: 1536, stopWords: 'english' });
                savedVocab.forEach(entry => {
                    cv.vocabulary[entry.word] = entry.vectorIndex;
                });
                console.log("query", query);
                const queryVectorMatrix = cv.transform([query]);
                const queryVectorStr = JSON.stringify(queryVectorMatrix[0]);
                const articles = await SELECT.from('com.candy.app.KnowledgeArticle')
                    .columns(
                        `COSINE_SIMILARITY(tags, TO_REAL_VECTOR('${queryVectorStr}')) AS similarity_score`,
                        'title',
                        'category',
                        'content'
                    )
                    .where(`COSINE_SIMILARITY(tags, TO_REAL_VECTOR('${queryVectorStr}')) IS NOT NULL`)
                    .orderBy`similarity_score DESC`
                    .limit(3);
                return articles;

            } catch (error) {
                console.error("Search Error:", error);
                req.error(500, "Search failed: " + error.message);
            }
        });


        this.on("embedding", async (req) => {
            try {
                const articles = await SELECT('ID', 'content').from('com.candy.app.KnowledgeArticle');
                if (!articles.length) return "No articles to process.";

                const textArray = articles.map(row => row.content);

                const cv = new CountVectorizer({ maxFeatures: 1536, stopWords: 'english' });
                const vectors = cv.fitTransform(textArray);

                const updatePromises = articles.map((article, index) => {
                    const stringifiedVector = JSON.stringify(vectors[index]);
                    return UPDATE('com.candy.app.KnowledgeArticle')
                        .set({ tags: stringifiedVector })
                        .where({ ID: article.ID });
                });
                await Promise.all(updatePromises);
                await DELETE.from('com.candy.app.Vocabulary');
                const vocabEntries = Object.entries(cv.vocabulary).map(([word, index]) => ({
                    word: word,
                    vectorIndex: index
                }));

                await INSERT.into('com.candy.app.Vocabulary').entries(vocabEntries);

                console.log(`Successfully vectorized ${articles.length} articles and saved ${vocabEntries.length} vocabulary words!`);
                return "Database successfully seeded with vectors AND vocabulary!";

            } catch (error) {
                console.error("Embedding Error:", error);
                req.error(500, "Embedding failed: " + error.message);
            }
        });

        return super.init();
    }
}

module.exports = CatalogService;