namespace com.candy.app;

using {
    cuid
} from '@sap/cds/common';

entity KnowledgeArticle : cuid{
   title: String;
   content :LargeString;
   category : String;
   tags : Vector(1536);
}

entity Conversation : cuid{
   title: String;
   createdAt  : Timestamp @cds.on.insert : $now;
   createdBy  : String    @cds.on.insert : $user;
   messages : Composition of many Message on messages.conversation = $self; 
}

entity Vocabulary {
    key word : String;
    vectorIndex : Integer;
}

entity Message : cuid{
   conversation : Association to one Conversation;
   role  :LargeString;
   content  : LargeString;
   createdAt : Timestamp @cds.on.insert : $now;
   tokenCount : Integer;
}