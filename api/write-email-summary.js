/**
 * ContextBridge API
 * Vercel Serverless Function:
 * POST /api/write-email-summary
 *
 * Purpose:
 * Receive selected ChatGPT Gmail digest records, map them to Feishu Bitable fields,
 * and batch-create records in a target Feishu Bitable table.
 */

const FEISHU_TOKEN_URL =
  "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";

function jsonResponse(res, statusCode, payload) {
  res.status(statusCode).json(payload);
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value;
}

function stripMarkdown(value) {
  if (value === undefined || value === null) return "";
  return String(value)
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .trim();
}

function toFeishuDateTimestamp(receivedTime, options = {}) { 
   const raw = stripMarkdown(receivedTime); 
 
   // 1. Prefer ISO 8601 datetime with timezone offset. 
   // Examples: 
   // - 2026-05-19T08:26:00+08:00 
   // - 2026-05-19T09:26:00+09:00 
   // - 2026-05-19T00:26:00Z 
   const isoWithTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/; 
 
   if (isoWithTimezone.test(raw)) { 
     const timestamp = new Date(raw).getTime(); 
 
     if (Number.isNaN(timestamp)) { 
       throw new Error(`Invalid ISO received_time: "${raw}".`); 
     } 
 
     return timestamp; 
   } 
 
   // 2. Fallback for legacy local format: 
   // - 2026-05-19 04:12 
   // - 2026/05/19 04:12 
   // - 05/19 04:12 if body.date or default_year is supplied 
   const timezone = options.timezone || process.env.DEFAULT_TIMEZONE || "Asia/Shanghai"; 
 
   const TIMEZONE_OFFSETS = { 
     "UTC": 0, 
     "Asia/Shanghai": 8, 
     "Asia/Tokyo": 9 
   }; 
 
   const offsetHours = TIMEZONE_OFFSETS[timezone]; 
 
   if (offsetHours === undefined) { 
     throw new Error( 
       `Unsupported timezone for non-ISO received_time: ${timezone}. Use ISO 8601 with timezone offset, such as 2026-05-19T08:26:00+08:00.` 
     ); 
   } 
 
   let year; 
   let month; 
   let day; 
   let hour; 
   let minute; 
 
   const fullMatch = raw.match( 
     /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})$/ 
   ); 
 
   if (fullMatch) { 
     year = Number(fullMatch[1]); 
     month = Number(fullMatch[2]); 
     day = Number(fullMatch[3]); 
     hour = Number(fullMatch[4]); 
     minute = Number(fullMatch[5]); 
   } else { 
     const shortMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})$/); 
 
     if (!shortMatch) { 
       throw new Error( 
         `Invalid received_time format: "${raw}". Use ISO 8601 with timezone offset, such as 2026-05-19T08:26:00+08:00.` 
       ); 
     } 
 
     const defaultYear = 
       options.defaultYear || 
       (options.date && String(options.date).match(/^(\d{4})[-/]/)?.[1]); 
 
     if (!defaultYear) { 
       throw new Error( 
         `received_time "${raw}" has no year. Provide top-level date/default_year or use ISO 8601.` 
       ); 
     } 
 
     year = Number(defaultYear); 
     month = Number(shortMatch[1]); 
     day = Number(shortMatch[2]); 
     hour = Number(shortMatch[3]); 
     minute = Number(shortMatch[4]); 
   } 
 
   return Date.UTC(year, month - 1, day, hour - offsetHours, minute, 0, 0); 
 }

function normalizeRecord(item, context) {
  const sender = stripMarkdown(item.sender);
  const subject = stripMarkdown(item.subject);
  const gmailUrl = stripMarkdown(item.gmail_url);
  const summary = stripMarkdown(item.summary);
  const actionOrRisk = stripMarkdown(item.action_or_risk);
  const recommendation = stripMarkdown(item.recommendation);
  const reason = stripMarkdown(item.reason);

  const recommendationText = reason
    ? `${recommendation}。${reason}`
    : recommendation;

  return {
    fields: {
      "发件人": sender,
      "收件时间": toFeishuDateTimestamp(item.received_time, context),
      "主题": {
        text: subject,
        link: gmailUrl
      },
      "一句话总结": summary,
      "关键行动 / 风险": actionOrRisk,
      "是否推荐阅读": recommendationText
    }
  };
}

function validatePayload(body) {
  if (!body || typeof body !== "object") {
    return "Request body must be a JSON object.";
  }

  if (!Array.isArray(body.records)) {
    return "Missing required field: records must be an array.";
  }

  if (body.records.length === 0) {
    return "records cannot be empty.";
  }

  const requiredFields = [
    "sender",
    "received_time",
    "subject",
    "gmail_url",
    "summary",
    "action_or_risk",
    "recommendation"
  ];

  for (const [index, record] of body.records.entries()) {
    for (const field of requiredFields) {
      if (
        record[field] === undefined ||
        record[field] === null ||
        String(record[field]).trim() === ""
      ) {
        return `records[${index}] missing required field: ${field}`;
      }
    }
  }

  return null;
}

async function getTenantAccessToken() {
  const appId = requiredEnv("FEISHU_APP_ID");
  const appSecret = requiredEnv("FEISHU_APP_SECRET");

  const response = await fetch(FEISHU_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8"
    },
    body: JSON.stringify({
      app_id: appId,
      app_secret: appSecret
    })
  });

  const data = await response.json();

  if (!response.ok || data.code !== 0) {
    throw new Error(
      `Failed to get tenant_access_token. Feishu response: ${JSON.stringify(data)}`
    );
  }

  return data.tenant_access_token;
}

async function batchCreateFeishuRecords(records) {
  const appToken = requiredEnv("FEISHU_APP_TOKEN");
  const tableId = requiredEnv("FEISHU_TABLE_ID");
  const tenantAccessToken = await getTenantAccessToken();

  const url =
    `https://open.feishu.cn/open-apis/bitable/v1/apps/${appToken}` +
    `/tables/${tableId}/records/batch_create`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tenantAccessToken}`,
      "Content-Type": "application/json; charset=utf-8"
    },
    body: JSON.stringify({ records })
  });

  const data = await response.json();

  if (!response.ok || data.code !== 0) {
    throw new Error(
      `Failed to create Feishu Bitable records. Feishu response: ${JSON.stringify(data)}`
    );
  }

  return data;
}

module.exports = async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return jsonResponse(res, 405, {
        success: false,
        message: "Method not allowed. Use POST."
      });
    }

    const expectedApiKey = requiredEnv("ACTION_API_KEY");
    const authHeader = req.headers.authorization || "";

    if (authHeader !== `Bearer ${expectedApiKey}`) {
      return jsonResponse(res, 401, {
        success: false,
        message: "Unauthorized."
      });
    }

    const validationError = validatePayload(req.body);
    if (validationError) {
      return jsonResponse(res, 400, {
        success: false,
        message: validationError
      });
    }

    const context = {
      timezone: req.body.timezone || process.env.DEFAULT_TIMEZONE || "Asia/Shanghai",
      date: req.body.date,
      defaultYear: req.body.default_year
    };

    const feishuRecords = req.body.records.map((item) =>
      normalizeRecord(item, context)
    );

    const feishuResponse = await batchCreateFeishuRecords(feishuRecords);

    return jsonResponse(res, 200, {
      success: true,
      inserted_count: req.body.records.length,
      message: `Successfully inserted ${req.body.records.length} records into Feishu Bitable.`,
      feishu_response: feishuResponse
    });
  } catch (error) {
    return jsonResponse(res, 500, {
      success: false,
      message: error.message
    });
  }
};
