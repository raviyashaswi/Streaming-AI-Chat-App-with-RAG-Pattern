sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/m/FormattedText",
    "sap/m/VBox",
    "sap/m/Panel",
    "sap/m/Text",
    "sap/m/Label",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageBox"
], function (Controller, FormattedText, VBox, Panel, Text, Label, JSONModel, MessageBox) {
    "use strict";

    return Controller.extend("com.candy.app.streamingaichatappui.controller.Main", {

        onInit: function () {
            this.getView().setModel(new JSONModel({ currentConversationId: null }), "appView");
            this._resetToWelcomePage();
        },

        _resetToWelcomePage: function () {
            this.getView().getModel("appView").setProperty("/currentConversationId", null);
            this.getView().getModel("appView").setProperty("/currentConversationTitle", "New Chat");
            this.byId("chatContainer").removeAllItems();
            this.byId("welcomePage").setVisible(true); 
            this.byId("sideNavigation").setSelectedKey("NEW_CHAT");
        },

        onConversationSelect: function (oEvent) {
            var oItem = oEvent.getParameter("item");
            var sKey = oItem.getKey();

            if (sKey === "NEW_CHAT") {
                this._resetToWelcomePage();
            } else {
                var sTitle = oItem.getText();
                this.getView().getModel("appView").setProperty("/currentConversationTitle", sTitle);
                this._loadConversationMessages(sKey);
            }

            if (sap.ui.Device.system.phone) {
                this.byId("toolPage").setSideExpanded(false);
            }
        },

        onDeleteConversation: function () {
            var sConvId = this.getView().getModel("appView").getProperty("/currentConversationId");
            if (!sConvId) return;

            MessageBox.confirm("Are you sure you want to delete this chat? This action cannot be undone.", {
                title: "Delete Chat",
                icon: MessageBox.Icon.WARNING,
                actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
                emphasizedAction: MessageBox.Action.DELETE,
                onClose: (sAction) => {
                    if (sAction === MessageBox.Action.DELETE) {
                        
                        var oNavList = this.byId("_IDGenNavigationList1");
                        var aItems = oNavList.getItems();
                        
                        var oTargetItem = aItems.find(function(item) {
                            return item.getKey() === sConvId;
                        });

                        if (oTargetItem && oTargetItem.getBindingContext()) {
                            oTargetItem.getBindingContext().delete().then(() => {
                                sap.m.MessageToast.show("Chat deleted successfully.");
                                this._resetToWelcomePage(); 
                            }).catch((oError) => {
                                console.error("Failed to delete", oError);
                                MessageBox.error("An error occurred while deleting the chat.");
                            });
                        } else {
                            MessageBox.error("Could not find the chat context to delete.");
                        }
                    }
                }
            });
        },

        // onOpenCreateDialog: function () {
        //     this.byId("createDialog").open();
        //     setTimeout(() => {
        //         this.byId("titleInput").focus();
        //     }, 100);
        // },

        // onCreateConfirm: function () {
        //     var oInput = this.byId("titleInput");
        //     var sTitle = oInput.getValue();

        //     if (!sTitle) {
        //         sap.m.MessageToast.show("Please enter a title");
        //         return;
        //     }

        //     this._executeCreateConversation(sTitle).then((sNewId) => {
        //         oInput.setValue("");
        //         this.byId("createDialog").close();
        //         this._selectConversationInNav(sNewId);
        //     }).catch(err => console.error(err));
        // },

        // onCreateCancel: function () {
        //     this.byId("titleInput").setValue("");
        //     this.byId("createDialog").close();
        // },

        onPost: async function (oEvent) {
            const sQuery = oEvent.getParameter("value").trim();
            if (!sQuery) return;

            let sCurrentConvId = this.getView().getModel("appView").getProperty("/currentConversationId");
            var oModel = this.getView().getModel();

            if (!sCurrentConvId) {
                try {
                    sCurrentConvId = await this._executeCreateConversation(sQuery.substring(0, 20).replace(/[\r\n]+/g, " ") + "...");
                    this._selectConversationInNav(sCurrentConvId);
                } catch (e) {
                    sap.m.MessageToast.show("Failed to create conversation");
                    return;
                }
            }

            this._appendMessage(sQuery, "user");
            this.byId("typingIndicator").setVisible(true);
            this._scrollToBottom();

            try {
                const oAction = oModel.bindContext("/chat(...)");
                oAction.setParameter("conversationId", sCurrentConvId);
                oAction.setParameter("userMessage", sQuery);

                await oAction.execute();
                const oResult = oAction.getBoundContext().getObject();

                this._appendMessage(oResult.content, "assistant", oResult, true);

            } catch (oError) {
                console.error("Chat action failed", oError);
                this._appendMessage("Sorry, I encountered an error processing your request.", "assistant");
            } finally {
                this.byId("typingIndicator").setVisible(false);
                this._scrollToBottom();
            }
        },

        onSideNavButtonPress: function () {
            var oToolPage = this.byId("toolPage");
            oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
        },

        // onConversationSelect: function (oEvent) {
        //     var sKey = oEvent.getParameter("item").getKey();

        //     if (sKey === "NEW_CHAT") {
        //         this.onOpenCreateDialog();
        //     } else {
        //         this._loadConversationMessages(sKey);
        //     }

        //     if (sap.ui.Device.system.phone) {
        //         this.byId("toolPage").setSideExpanded(false);
        //     }
        // },

        _executeCreateConversation: function (sTitle) {
            return new Promise((resolve, reject) => {
                var oModel = this.getView().getModel();
                var oAction = oModel.bindContext("/createConversation(...)");
                oAction.setParameter("title", sTitle || "New Chat");

                oAction.execute().then(() => {
                    return oAction.getBoundContext().requestObject();
                }).then((oResult) => {
                    var sNewId = oResult.ID || (oResult.value && oResult.value.ID);
                    oModel.refresh();
                    this.getView().getModel("appView").setProperty("/currentConversationId", sNewId);
                    this.byId("chatContainer").removeAllItems();
                    resolve(sNewId);
                }).catch(reject);
            });
        },

        _selectConversationInNav: function (sId) {
            var oNavList = this.byId("_IDGenNavigationList1");
            var oBinding = oNavList.getBinding("item");
            if (oBinding) {
                oBinding.attachEventOnce("dataReceived", () => this.byId("sideNavigation").setSelectedKey(sId));
            } else {
                setTimeout(() => this.byId("sideNavigation").setSelectedKey(sId), 300);
            }
        },

        _loadConversationMessages: function (sConversationId) {
            this.getView().getModel("appView").setProperty("/currentConversationId", sConversationId);
            var oContainer = this.byId("chatContainer");
            oContainer.removeAllItems();

            if (this.byId("welcomePage")) {
                this.byId("welcomePage").setVisible(false);
            }

            var oModel = this.getView().getModel();
            var oListBinding = oModel.bindList("/Message", null, [
                new sap.ui.model.Sorter("createdAt", false) 
            ], [
                new sap.ui.model.Filter("conversation_ID", sap.ui.model.FilterOperator.EQ, sConversationId)
            ]);
        oListBinding.requestContexts(0, 100).then(function (aContexts) {
                var aMessages = aContexts.map(function(ctx) { return ctx.getObject(); });

                aMessages.sort(function(a, b) {
                    var timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    var timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    
                    if (timeA === timeB) {
                        if (a.role === "user" && b.role !== "user") return -1;
                        if (a.role !== "user" && b.role === "user") return 1;
                        return 0;
                    }
                    return timeA - timeB; 
                });

                aMessages.forEach(function (msg) {
                    this._appendMessage(msg.content, msg.role, msg);
                }.bind(this));

                this._scrollToBottom();
            }.bind(this)).catch(function (oError) {
                console.error("Failed to load V4 messages", oError);
                sap.m.MessageToast.show("Error loading conversation history.");
            });
        },

        _appendMessage: function (sText, sSender, oData, bStream = false) {
            const oContainer = this.byId("chatContainer");
            const isAssistant = sSender === "assistant";
             if (this.byId("welcomePage")) {
                this.byId("welcomePage").setVisible(false);
            }

            let oMessageItem;

            if (!isAssistant) {
                
                // const oUserLabel = new Label({ text: "USER", design: "Bold" })
                //     .addStyleClass("sapUiTinyMarginBottom userLabelOrange");

              
                const oUserText = new Text({ text: sText });

                oMessageItem = new VBox({
                    alignItems: "End", 
                    width: "100%",
                    items: [
                        new VBox({
                            items: [
                                // oUserLabel,
                                oUserText
                            ]
                        }).addStyleClass("sapUiContentPadding sapUiSmallMarginTopBottom sapUiMediumMarginEnd userChatBubbleNew")
                    ]
                });
            } else {
               
                const oTextControl = new FormattedText({ htmlText: `<b>CandyAssist</b><br/>${bStream ? '' : sText}` });
                
                oMessageItem = new VBox({
                    width: "98%",
                    items: [
                        oTextControl,
                        oData && oData.tokenCount ? new Label({ text: `Tokens: ${oData.tokenCount}`, design: "Bold" }).addStyleClass("sapUiTinyMarginTop") : null
                    ]
                }).addStyleClass("sapUiSmallMarginTop sapUiContentPadding aiChatBubble"); 

                if (oData && oData.usedContext) {
                    try {
                        const aArticles = typeof oData.usedContext === 'string' ? JSON.parse(oData.usedContext) : oData.usedContext;
                        if (aArticles.length > 0) {
                            const oPanel = new Panel({
                                headerText: `Sources Used (${aArticles.length})`,
                                expandable: true,
                                expanded: false,
                                content: aArticles.map(a => new Text({ text: ` • ${a.title || a.category}` }))
                            }).addStyleClass("sapUiTinyMarginTop");
                            oMessageItem.addItem(oPanel);
                        }
                    } catch (e) {
                        console.warn("Could not parse usedContext", e);
                    }
                }

                if (bStream) {
                    let i = 0;
                    let sCurrentText = "";
                    const streamInterval = setInterval(() => {
                        sCurrentText += sText.charAt(i);
                        oTextControl.setHtmlText(`<b>CandyAssist</b><br/>${sCurrentText}`);
                        this._scrollToBottom();
                        i++;
                        if (i >= sText.length) {
                            clearInterval(streamInterval);
                        }
                    }, 5); // Adjust typing speed here
                }
            }

            oContainer.addItem(oMessageItem);
            
            if (!bStream) {
                this._scrollToBottom();
            }
        },

        _scrollToBottom: function () {
            const oScroll = this.byId("chatScroll");
            setTimeout(() => oScroll.scrollTo(0, 10000), 100);
        }
    });
});