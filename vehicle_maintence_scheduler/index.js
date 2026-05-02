require('dotenv').config();
const express = require('express');
const axios = require('axios');
const logger = require('../logging_middleware/index');

const app = express();
app.use(express.json());

const TOKEN = process.env.BEARER_TOKEN;
const BASE_URL = process.env.BASE_URL;
const PORT = process.env.PORT || 3001;

// init logger with bearer token
logger.init(TOKEN);

const authHeader = () => ({ Authorization: `Bearer ${TOKEN}` });

// 0/1 Knapsack using DP - no external libraries
// standard bottom-up approach
// returns { totalImpact, selectedIndexes }
function knapsack(vehicles, capacity) {
  const n = vehicles.length;

  // dp[i][w] = max impact using first i items with capacity w
  // using 1D rolling array to save memory
  const dp = new Array(capacity + 1).fill(0);

  // we also need to trace back which items were picked
  // keep a 2d table for traceback - n x (capacity+1)
  const keep = [];
  for (let i = 0; i < n; i++) {
    keep.push(new Array(capacity + 1).fill(false));
  }

  for (let i = 0; i < n; i++) {
    const { Duration, Impact } = vehicles[i];
    // traverse backwards to avoid using item more than once
    for (let w = capacity; w >= Duration; w--) {
      if (dp[w - Duration] + Impact > dp[w]) {
        dp[w] = dp[w - Duration] + Impact;
        keep[i][w] = true;
      }
    }
  }

  // traceback to find which items were selected
  const selected = [];
  let w = capacity;
  for (let i = n - 1; i >= 0; i--) {
    if (keep[i][w]) {
      selected.push(i);
      w -= vehicles[i].Duration;
    }
  }

  return {
    totalImpact: dp[capacity],
    selectedIndexes: selected
  };
}

// GET /schedule - main endpoint
// fetches depots + vehicles, runs knapsack per depot
app.get('/schedule', async (req, res) => {
  await logger.Log('backend', 'info', 'handler', 'GET /schedule called');

  try {
    // fetch depots
    await logger.Log('backend', 'info', 'service', 'Fetching depots from external API');
    const depotRes = await axios.get(`${BASE_URL}/evaluation-service/depots`, {
      headers: authHeader()
    });
    const depots = depotRes.data.depots;
    await logger.Log('backend', 'info', 'service', `Fetched ${depots.length} depots successfully`);

    // fetch vehicles
    await logger.Log('backend', 'info', 'service', 'Fetching vehicles from external API');
    const vehicleRes = await axios.get(`${BASE_URL}/evaluation-service/vehicles`, {
      headers: authHeader()
    });
    const vehicles = vehicleRes.data.vehicles;
    await logger.Log('backend', 'info', 'service', `Fetched ${vehicles.length} vehicles successfully`);

    const results = [];

    for (const depot of depots) {
      await logger.Log(
        'backend', 'debug', 'domain',
        `Running knapsack for depot ${depot.ID} with capacity ${depot.MechanicHours} and ${vehicles.length} tasks`
      );

      const { totalImpact, selectedIndexes } = knapsack(vehicles, depot.MechanicHours);

      const selectedTasks = selectedIndexes.map(i => vehicles[i].TaskID);

      await logger.Log(
        'backend', 'info', 'domain',
        `Depot ${depot.ID} optimization done. Total impact: ${totalImpact}, Tasks selected: ${selectedTasks.length}`
      );

      results.push({
        depotID: depot.ID,
        mechanicHours: depot.MechanicHours,
        totalImpact,
        selectedTasks
      });
    }

    await logger.Log('backend', 'info', 'handler', 'Schedule computed for all depots, sending response');
    res.json({ schedule: results });

  } catch (err) {
    await logger.Log('backend', 'error', 'handler', `Failed to compute schedule: ${err.message}`);
    res.status(500).json({ error: 'Something went wrong', detail: err.message });
  }
});

app.listen(PORT, () => {
  logger.Log('backend', 'info', 'config', `Vehicle scheduler service running on port ${PORT}`);
});
