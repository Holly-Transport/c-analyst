import { showTypingIndicator, hideTypingIndicator, scrollToBottom, markdownToHtml } from './chatbot-utils.js';
import { getServerResponse, getStaticResponse } from './chatbot-responses.js';

export class HollyChatbot {
    constructor() {
        this.password = null;
        this.chatMessages = document.getElementById('chatMessages');
        this.chatInput = document.getElementById('chatInput');
        this.sendButton = document.getElementById('sendButton');
        this.pendingQuery = null;
        this.conversationHistory = [];
    }

    init() {
        if (this.sendButton && this.chatInput) {
            this.sendButton.addEventListener('click', () => this.handleSend());
            this.chatInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') this.handleSend();
            });
        }
    }

    async handleSend() {
        const userInput = this.chatInput.value.trim();
        if (!userInput) return;

        if (!this.password) {
            return await this.requestPassword(userInput);
        }

        this.addMessage(userInput, 'user');
        this.chatInput.value = '';
        showTypingIndicator(this.chatMessages);

        try {
            const response = await this.generateResponse(userInput);
            hideTypingIndicator();
            this.typeOutResponse(response);
        } catch (err) {
            hideTypingIndicator();
            if (err.status === 401) {
                // Password was invalidated server-side — re-prompt
                this.password = null;
                this.pendingQuery = userInput;
                this.addMessage('🔒 Session expired. Please re-enter the access password.', 'bot');
                this.chatInput.placeholder = 'Enter password...';
            } else {
                this.addMessage("⚠️ Error: Unable to respond. Please try again later.", "bot");
            }
        }
    }

    async requestPassword(input) {
        if (!this.pendingQuery) {
            this.pendingQuery = input;
            this.chatInput.value = '';
            this.addMessage('🔒 Please enter the access password to continue.', 'bot');
            this.chatInput.placeholder = 'Enter password...';
            return;
        }

        // Validate password against server before proceeding
        try {
            const res = await fetch('/unlock', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: input })
            });

            if (res.ok) {
                this.password = input;
                this.addMessage('🎉 **Welcome!** Authentication successful.', 'bot');
                this.chatInput.placeholder = 'Ask about AI, partnerships, skills, or vision...';

                const query = this.pendingQuery;
                this.pendingQuery = null;
                this.chatInput.value = query;
                this.handleSend();
            } else {
                this.chatInput.value = '';
                this.addMessage('❌ Incorrect password. Please try again.', 'bot');
            }
        } catch (err) {
            this.addMessage('⚠️ Error verifying password. Please try again.', 'bot');
        }
    }

    async generateResponse(message) {
        let response;
        try {
            response = await getServerResponse(message, this.conversationHistory, this.password);
        } catch (err) {
            if (err.status === 401) throw err; // let handleSend deal with re-auth
            console.error("Chat error:", err);
            response = { answer: getStaticResponse(), sources: [] };
        }

        this.conversationHistory.push({ role: "user", content: message });
        this.conversationHistory.push({ role: "assistant", content: response.answer });

        return response;
    }

    addMessage(text, sender) {
        const div = document.createElement('div');
        div.className = `message ${sender}`;
        div.innerHTML = `<p>${markdownToHtml(text)}</p>`;
        this.chatMessages.appendChild(div);
        scrollToBottom(this.chatMessages);
    }

    typeOutResponse(response) {
        let index = 0;
        const div = document.createElement('div');
        div.className = 'message bot';
        const p = document.createElement('p');
        div.appendChild(p);
        this.chatMessages.appendChild(div);

        const interval = setInterval(() => {
            p.innerHTML = markdownToHtml(response.answer.slice(0, index++));
            scrollToBottom(this.chatMessages);
            if (index > response.answer.length) {
                clearInterval(interval);
                if (response.sources && response.sources.length) {
                    const sourceDiv = document.createElement('div');
                    sourceDiv.className = 'sources';
                    const sourceHtml = response.sources.map(s =>
                        `<div class="source-block"><strong>${s.label}:</strong> ${s.snippet}</div>`
                    ).join('<br>');
                    sourceDiv.innerHTML = `<hr><em>Sources:</em><br>${sourceHtml}`;
                    div.appendChild(sourceDiv);
                }
            }
        }, 10);
    }
}
