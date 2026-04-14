const cds = require('@sap/cds');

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
                return JSON.stringify(articles);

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