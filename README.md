# ContextBridge API

ContextBridge API is a Vercel middleware service that writes selected ChatGPT-generated Gmail digest records into Feishu Bitable.

## Workflow

ChatGPT digest table -> user selects rows -> Skill generates JSON -> GPT Action calls Vercel API -> Vercel writes records to Feishu Bitable.

## Target Feishu Bitable fields

Your Feishu table should include these fields:

| Field | Type |
|---|---|
| 发件人 | Text |
| 收件时间 | Date |
| 主题 | Hyperlink |
| 一句话总结 | Text |
| 关键行动 / 风险 | Text |
| 是否推荐阅读 | Text |

The field `时间顺序` is not written by this API.

## Environment variables

Configure these in Vercel Project Settings -> Environment Variables:

```text
FEISHU_APP_ID=cli_xxxxxxxxxxxxx
FEISHU_APP_SECRET=your_feishu_app_secret
FEISHU_APP_TOKEN=your_bitable_app_token
FEISHU_TABLE_ID=your_bitable_table_id
ACTION_API_KEY=replace-with-a-long-random-secret
DEFAULT_TIMEZONE=Asia/Shanghai
```

Do not expose `FEISHU_APP_SECRET` in ChatGPT conversations.

## Endpoints

### Health check

```http
GET /api/health
```

### Write selected records

```http
POST /api/write-email-summary
Authorization: Bearer YOUR_ACTION_API_KEY
Content-Type: application/json
```

Request body:

```json
{
  "date": "2026-05-19",
  "timezone": "Asia/Shanghai",
  "records": [
    {
      "sender": "Figma announcements@figma.com",
      "received_time": "2026-05-19 08:26",
      "subject": "Connect your vibe-coding workflow to Figma",
      "gmail_url": "https://mail.google.com/mail/#all/19e3da0d3f930c82",
      "summary": "Figma 介绍通过 Figma MCP，把本地 vibe-coded prototype 推送到 Figma 画布中进行团队协作、修改，并回到生产代码。",
      "action_or_risk": "可作为你学习 Figma + AI coding + MCP 工作流的实操素材。",
      "recommendation": "强烈推荐阅读",
      "reason": "与你当前的 AI 产品设计、Figma、TRAE/Cursor 类工作流高度相关。"
    }
  ]
}
```

## Deploy to Vercel

1. Create a GitHub repository named `contextbridge-api`.
2. Upload this project.
3. Import the GitHub repository into Vercel.
4. Add all environment variables listed above.
5. Deploy.
6. Test `GET https://YOUR-VERCEL-DOMAIN.vercel.app/api/health`.
7. Test `POST /api/write-email-summary` with `tests/sample-payload.json`.

## Configure GPT Action

1. Open your Custom GPT configuration.
2. Add an Action.
3. Paste `gpt-action/openapi.yaml`.
4. Replace `https://YOUR-VERCEL-DOMAIN.vercel.app` with your deployed Vercel domain.
5. Configure Bearer authentication with the same `ACTION_API_KEY`.
6. Add `gpt-action/custom-gpt-instructions.md` to the Custom GPT instructions.
