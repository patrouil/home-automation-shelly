CONFIG = {
  POWER_EVENT: "em",
  SCRIPT_EVENT: "script",

  MQTT_STATUS_TOPIC: "home",
  MQTT_PERIOD_SUBTOPIC: "period",

  NIGHT_TRIGGER: 0.0,
  NIGHT_PERIOD: "night",
  DAY_TRIGGER: 5.0,
  DAY_PERIOD: "day",
}

RUNNING = {
  // remember no more than 5 calls.
  period: null,
  timestamp: null
}


function is_def(x) {
  return (x !== "undefined");
}

function send_status(subtopic, value, retain) {
  t = CONFIG.MQTT_STATUS_TOPIC + "/" + subtopic;
  //v = "" + value; // convert to string
  MQTT.publish(t, value, 0, retain);
}

function eventDispatchHandler(event, ud) {

  if ((event.name === CONFIG.POWER_EVENT)) {
    if (!is_def(event.delta)) return;
    let p = event.delta.total_act_power;

    if (p <= CONFIG.NIGHT_TRIGGER) {
      if (RUNNING.period !== CONFIG.NIGHT_PERIOD) {
        RUNNING.period = CONFIG.NIGHT_PERIOD;
        send_status(CONFIG.MQTT_PERIOD_SUBTOPIC, RUNNING.period);
      }
    } else if (p > CONFIG.DAY_TRIGGER) {
      if (RUNNING.period !== CONFIG.DAY_PERIOD) {
        RUNNING.period = CONFIG.DAY_PERIOD;
        send_status(CONFIG.MQTT_PERIOD_SUBTOPIC, RUNNING.period);
      }
    }
  }
}

function boot() {
  // start handler
  Shelly.addStatusHandler(eventDispatchHandler);
  RUNNING.timestamp = Date.now();
}

boot();
