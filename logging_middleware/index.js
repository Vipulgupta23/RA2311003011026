// logging_middleware/index.js
// Reusable logging package - sends all logs to the evaluation service
// No console.log allowed anywhere, this is the only logger

const axios = require('axios');

const LOG_ENDPOINT = 'http://20.207.122.201/evaluation-service/logs';

let _token = '';

// call this once at startup with your Bearer token
function init(bearerToken) {
  _token = bearerToken;
}

// Log(stack, level, package, message) - posts to evaluation log API
async function Log(stack, level, pkg, message) {
  if (!_token) {
    // can't do much here without a token
    return;
  }

  try {
    const res = await axios.post(LOG_ENDPOINT, {
      stack: stack,
      level: level,
      package: pkg,
      message: message
    }, {
      headers: {
        'Authorization': `Bearer ${_token}`,
        'Content-Type': 'application/json'
      }
    });
    // log created: res.data.logID
  } catch (err) {
    // silently fail - we can't log a log failure recursively
    // writing to stderr as last resort
    process.stderr.write(`[LOG FAIL] ${err.message}\n`);
  }
}

module.exports = { init, Log };
