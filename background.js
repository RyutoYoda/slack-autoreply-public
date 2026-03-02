// Background script for Ollama API calls (Qwen3)

const LOG_PREFIX = 'SLACK-AI:';
const OLLAMA_URL = 'http://localhost:11434';
const MODEL_NAME = 'qwen3:8b';

function log(...args) {
  console.log(LOG_PREFIX, ...args);
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'generateAutoReply') {
    log('Received generateAutoReply request');
    generateAutoReply(request.messageText, request.surroundingMessages, request.senderName, request.myName)
      .then(result => {
        log('Sending auto-reply result back:', result);
        sendResponse(result);
      })
      .catch(error => {
        console.error(LOG_PREFIX, 'Auto-reply error:', error);
        sendResponse({ reply: null, error: error.message });
      });
    return true;
  }

  if (request.action === 'testOllamaConnection') {
    log('Testing Ollama connection');
    testOllamaConnection()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
});

async function testOllamaConnection() {
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`);
    if (!response.ok) {
      return { success: false, error: 'Ollama is not running' };
    }
    const data = await response.json();
    const models = data.models || [];
    const hasQwen = models.some(m => m.name.includes('qwen3'));

    if (!hasQwen) {
      return { success: false, error: 'Qwen3 model not found. Run: ollama pull qwen3:8b' };
    }

    return { success: true, models: models.map(m => m.name) };
  } catch (error) {
    return { success: false, error: 'Cannot connect to Ollama. Run: brew services start ollama' };
  }
}

async function generateAutoReply(messageText, surroundingMessages, senderName, myName = '私') {
  log('generateAutoReply called with:', { messageText: messageText?.substring(0, 50), senderName, myName });

  const prompt = `あなたは私（${myName}）の代わりにSlackで返信を書きます。

${surroundingMessages ? `【スレッドの会話履歴】
${surroundingMessages}
` : ''}
【私宛のメンション】
${senderName}さん: ${messageText}

【思考ステップ】まず以下を整理してから返信を考えてください：
1. 会話の流れ: 誰が何について話しているか？
2. 相手の意図: ${senderName}さんは私に何を求めている？（依頼/質問/確認/報告 など）
3. 適切な返答: 相手の求めていることに対してどう応えるべきか？

【返信ルール】
- 必ず「ありがとうございます。」から始める
- 相手が求めていることに正確に応える（聞かれてないことを聞き返さない）
- ビジネスカジュアル（丁寧だけど堅すぎない）
- 1〜2文で簡潔に
- 依頼されたら「承知いたしました」「対応いたします」
- 質問されたら答える、わからなければ「確認します」
- 絵文字は使わない

返信文のみ出力（思考過程は出力しない）:`;

  log(`Calling Ollama API with model ${MODEL_NAME}...`);

  try {
    const response = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL_NAME,
        prompt: prompt,
        stream: false,
        think: false,
        options: {
          temperature: 0.7,
          num_predict: 300
        }
      })
    });

    log('Response status:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error(LOG_PREFIX, 'Ollama API error:', response.status, errorText);
      return { reply: null, error: `API error ${response.status}: ${errorText}` };
    }

    const data = await response.json();
    log('Ollama response:', JSON.stringify(data).substring(0, 300));

    let content = data.response || '';

    // Clean up: remove thinking tags if present (Qwen3 sometimes adds these)
    content = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    content = content.replace(/<\/think>/g, '').trim();

    // If response is empty but thinking exists, log warning
    if (!content && data.thinking) {
      log('Warning: Response empty but thinking present, increasing num_predict may help');
    }

    log('Auto-reply content:', content);

    return {
      reply: content.trim()
    };
  } catch (error) {
    console.error(LOG_PREFIX, 'Fetch error:', error);
    return { reply: null, error: error.message };
  }
}
