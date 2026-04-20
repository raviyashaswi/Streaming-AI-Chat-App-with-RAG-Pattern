using {com.candy.app as my} from '../db/schema';

service Catalog {
  entity KnowledgeArticle as
    projection on my.KnowledgeArticle
    excluding {
      tags
    };

  entity Conversation     as projection on my.Conversation order by createdAt desc;
  entity Message          as projection on my.Message;

  function embedding() returns String;
  action search(query: String) returns array of KnowledgeArticle;
  action chat(conversationId: UUID, userMessage: String) returns Message;
  action createConversation(title: String) returns Conversation;

}
