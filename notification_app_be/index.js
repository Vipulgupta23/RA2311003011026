require('dotenv').config();
const express = require('express');
const axios = require('axios');
const logger = require('../logging_middleware/index');

const app = express();
app.use(express.json());

const TOKEN = process.env.BEARER_TOKEN;
const BASE_URL = process.env.BASE_URL;
const PORT = process.env.PORT || 3002;

logger.init(TOKEN);

const authHeader = () => ({ Authorization: `Bearer ${TOKEN}` });

// type weights as per PRD
const TYPE_WEIGHT = {
  Placement: 3,
  Result: 2,
  Event: 1
};

// Min-heap implementation (no external libraries)
// We maintain a heap of size N - root is always the lowest priority item
// so we can easily evict it when a higher priority item comes in
class MinHeap {
  constructor() {
    this.heap = [];
  }

  size() {
    return this.heap.length;
  }

  // returns the item with lowest priority score (root)
  peek() {
    return this.heap[0];
  }

  push(item) {
    this.heap.push(item);
    this._bubbleUp(this.heap.length - 1);
  }

  pop() {
    const top = this.heap[0];
    const last = this.heap.pop();
    if (this.heap.length > 0) {
      this.heap[0] = last;
      this._sinkDown(0);
    }
    return top;
  }

  _bubbleUp(idx) {
    while (idx > 0) {
      const parent = Math.floor((idx - 1) / 2);
      if (this.heap[parent].priorityScore <= this.heap[idx].priorityScore) break;
      // swap
      [this.heap[parent], this.heap[idx]] = [this.heap[idx], this.heap[parent]];
      idx = parent;
    }
  }

  _sinkDown(idx) {
    const n = this.heap.length;
    while (true) {
      let smallest = idx;
      const left = 2 * idx + 1;
      const right = 2 * idx + 2;

      if (left < n && this.heap[left].priorityScore < this.heap[smallest].priorityScore) {
        smallest = left;
      }
      if (right < n && this.heap[right].priorityScore < this.heap[smallest].priorityScore) {
        smallest = right;
      }

      if (smallest === idx) break;

      [this.heap[smallest], this.heap[idx]] = [this.heap[idx], this.heap[smallest]];
      idx = smallest;
    }
  }
}

// compute priority score for a notification
// priorityScore = (typeWeight * 1_000_000_000) + unixTimestamp
function getPriorityScore(notification) {
  const weight = TYPE_WEIGHT[notification.Type] || 0;
  const ts = Math.floor(new Date(notification.Timestamp).getTime() / 1000);
  return weight * 1_000_000_000 + ts;
}

// GET /notifications/priority-inbox?topN=10
// Returns top N unread notifications by priority using min-heap
app.get('/notifications/priority-inbox', async (req, res) => {
  const topN = parseInt(req.query.topN) || 10;

  await logger.Log('backend', 'info', 'handler', `GET /notifications/priority-inbox called, topN=${topN}`);

  try {
    await logger.Log('backend', 'info', 'service', 'Fetching notifications from external API');

    const response = await axios.get(`${BASE_URL}/evaluation-service/notifications`, {
      headers: authHeader()
    });

    const notifications = response.data.notifications;
    await logger.Log('backend', 'info', 'service', `Fetched ${notifications.length} notifications from API`);

    await logger.Log('backend', 'debug', 'domain', `Building priority queue for top-${topN} notifications`);

    const heap = new MinHeap();

    // O(n log k) - classic top-k with min-heap
    for (const notif of notifications) {
      const score = getPriorityScore(notif);
      const item = { ...notif, priorityScore: score };

      if (heap.size() < topN) {
        heap.push(item);
      } else if (score > heap.peek().priorityScore) {
        // new item is more important than least important in heap
        heap.pop();
        heap.push(item);
      }
    }

    // extract all from heap and sort descending (highest priority first)
    const result = [];
    while (heap.size() > 0) {
      result.push(heap.pop());
    }
    result.sort((a, b) => b.priorityScore - a.priorityScore);

    const topNotif = result[0];
    await logger.Log(
      'backend', 'info', 'domain',
      `Priority inbox computed. Top notification: ${topNotif?.Type} - ${topNotif?.Message}`
    );

    res.json({
      topNotifications: result,
      count: result.length
    });

  } catch (err) {
    await logger.Log('backend', 'error', 'handler', `Failed to fetch notifications: ${err.message}`);
    res.status(500).json({ error: 'Failed to compute priority inbox', detail: err.message });
  }
});

// GET /notifications/all - simple passthrough, fetch all
app.get('/notifications/all', async (req, res) => {
  await logger.Log('backend', 'info', 'handler', 'GET /notifications/all called');

  try {
    await logger.Log('backend', 'info', 'service', 'Fetching all notifications from external API');
    const response = await axios.get(`${BASE_URL}/evaluation-service/notifications`, {
      headers: authHeader()
    });

    const notifications = response.data.notifications;
    await logger.Log('backend', 'info', 'service', `Returning ${notifications.length} notifications`);

    res.json({ notifications, count: notifications.length });

  } catch (err) {
    await logger.Log('backend', 'error', 'handler', `Failed to fetch notifications: ${err.message}`);
    res.status(500).json({ error: 'Failed to fetch notifications', detail: err.message });
  }
});

app.listen(PORT, () => {
  logger.Log('backend', 'info', 'config', `Notification service running on port ${PORT}`);
});
