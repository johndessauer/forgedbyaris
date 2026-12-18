// Streamable HTTP, stateless JSON-RPC.
// One JSON object per POST. No session id. GET and DELETE are rejected
// because the server does not stream unsolicited messages.
// A JSON body is returned when the client accepts application/json or
// sends no Accept header. A client that asks only for text/event-stream
// gets one SSE message.

const tools = require('./mcp-tools');

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const DEFAULT_PROTOCOL = '2025-03-26';

function negotiate(clientVersion) {
  if (PROTOCOL_VERSIONS.indexOf(clientVersion) !== -1) return clientVersion;
  return DEFAULT_PROTOCOL;
}

function result(id, value) {
  return { jsonrpc: '2.0', id: id, result: value };
}

function failure(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

function toolResult(payload, isError) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    isError: !!isError,
  };
}

function isNotification(message) {
  return !!message && typeof message.method === 'string' && !Object.prototype.hasOwnProperty.call(message, 'id');
}

async function dispatch(message, ctx) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return { status: 400, body: failure(message && message.id, -32600, 'Invalid Request'), log: null };
  }
  if (isNotification(message)) {
    return {
      status: 202,
      body: null,
      log: { toolName: message.method, status: 'ok' },
    };
  }

  if (message.method === 'initialize') {
    const params = message.params || {};
    return {
      status: 200,
      body: result(message.id, {
        protocolVersion: negotiate(params.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'FORGE', version: '1.0.0' },
        instructions: tools.INSTRUCTIONS,
      }),
      log: { toolName: 'initialize', status: 'ok' },
    };
  }

  if (message.method === 'ping') {
    return { status: 200, body: result(message.id, {}), log: { toolName: 'ping', status: 'ok' } };
  }

  if (message.method === 'tools/list') {
    return {
      status: 200,
      body: result(message.id, { tools: tools.listTools(ctx.token.scopes) }),
      log: { toolName: 'tools/list', status: 'ok' },
    };
  }

  if (message.method === 'tools/call') {
    const params = message.params || {};
    const name = params.name;
    if (typeof name !== 'string' || !name) {
      return {
        status: 200,
        body: failure(message.id, -32602, 'Tool name is required.'),
        log: { toolName: 'tools/call', status: 'error', errorCode: 'invalid_params' },
      };
    }
    let args = params.arguments;
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch (err) {
        return {
          status: 200,
          body: failure(message.id, -32602, 'Tool arguments must be an object.'),
          log: { toolName: name, status: 'error', errorCode: 'invalid_params' },
        };
      }
    }
    if (args == null) args = {};
    if (typeof args !== 'object' || Array.isArray(args)) {
      return {
        status: 200,
        body: failure(message.id, -32602, 'Tool arguments must be an object.'),
        log: { toolName: name, status: 'error', errorCode: 'invalid_params' },
      };
    }
    const called = await tools.callTool(name, args, ctx);
    if (called.unknown) {
      return {
        status: 200,
        body: failure(message.id, -32602, 'Unknown tool.'),
        log: { toolName: name, status: 'error', errorCode: 'unknown_tool' },
      };
    }
    return {
      status: 200,
      body: result(message.id, toolResult(called.data, called.isError)),
      log: {
        toolName: name,
        status: called.isError ? (called.data && called.data.code === 'insufficient_scope' ? 'denied' : 'error') : 'ok',
        errorCode: called.isError && called.data ? (called.data.code || 'tool_error') : null,
      },
    };
  }

  return {
    status: 200,
    body: failure(message.id, -32601, 'Method not found.'),
    log: { toolName: message.method, status: 'error', errorCode: 'method_not_found' },
  };
}

function wantsSseOnly(event) {
  const headers = (event && event.headers) || {};
  const accept = String(headers.accept || headers.Accept || '');
  if (!accept) return false;
  return accept.indexOf('text/event-stream') !== -1 && accept.indexOf('application/json') === -1;
}

function encodeBody(event, body) {
  if (body == null) return { contentType: 'application/json', body: '' };
  const json = JSON.stringify(body);
  if (!wantsSseOnly(event)) return { contentType: 'application/json', body: json };
  return {
    contentType: 'text/event-stream',
    body: 'event: message\ndata: ' + json + '\n\n',
  };
}

module.exports = {
  PROTOCOL_VERSIONS,
  dispatch,
  encodeBody,
  failure,
  wantsSseOnly,
};
