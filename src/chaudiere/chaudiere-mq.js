//
//

const CONFIG = {
  debug : true,
  timer_interval: 30,  // in sec.
  min_count: 0,
  level1_trigger: 1,
  level2_trigger: 3,
  level3_trigger: 6,
  max_count: 7,

  MQTT_DELESTAGE_TOPIC : "shellypro3-chaudiere/query/overload",
  DELESTAGE_URL: "delestage",
  STATUS_URL : "Status.RUNNING",
};

let RUNNING = {
  mainCounter: 1,  // not zero for a reset a startup.
  thermostatInput: false,
  relay1: false,
  relay2: false,
  relay3: false,

  delestage: false,
  error_msg: null,
};

let countTimer = null;

function logger(message, prefix) {
  //exit if the debug isn't enabled
  if (!CONFIG.debug) {
    return;
  }
  let finalText = "";
  //if the message is list loop over it
  if (Array.isArray(message)) {
    for (let i = 0; i < message.length; i++) {
      finalText = finalText + " " + JSON.stringify(message[i]);
    }
  } else {
    finalText = JSON.stringify(message);
  }
  //the prefix must be string
  if (typeof prefix !== "string") {
    prefix = "";
  } else {
    prefix = prefix + ":";
  }
  console.log(prefix, finalText);
}

function _traceRunning() {
  logger(["counter " , RUNNING.mainCounter, " / thermostat ", RUNNING.thermostatInput, " / delestage ", RUNNING.delestage], "INFO" );
  logger( ["relay1 ", RUNNING.relay1, " / relay2 ", RUNNING.relay2, " / relay3 ", RUNNING.relay3] , "INFO");
}

function activateOneRelay(id, state) {
  Shelly.call("Switch.Set", {"id": id, "on": state},
    function (result, error_code, error_message) {
      if (error_code !== 0) {
        console.log(error_message);
        RUNNING.error_msg = error_message
        RUNNING.mainCounter += 1
      } else {
        logger( ["relay ", id, " is now ", state, " and was ", result.was_on ], "INFO");
      }
    }
  );
}

function activateRelays() {
  activateOneRelay(0, RUNNING.relay1);
  activateOneRelay(1, RUNNING.relay2);
  activateOneRelay(2, RUNNING.relay3);
  _traceRunning();
}

function _handleCountContext(running) {
  RUNNING.relay1 = (RUNNING.mainCounter >= CONFIG.level1_trigger);
  RUNNING.relay2 = (RUNNING.mainCounter >= CONFIG.level2_trigger);
  RUNNING.relay3 = (RUNNING.mainCounter >= CONFIG.level3_trigger)
    && ( ! RUNNING.delestage );
  // un garde fou pour ne pas etre bloque en delestage.
  // si le besoin de chauffe baisse naturellement alors lever la contrainte.
  if (RUNNING.mainCounter < CONFIG.level3_trigger
      &&  ! RUNNING.thermostatInput )
    RUNNING.delestage = false;

  activateRelays();
}


/* for debug purpose
curl 'http://192.168.X.Y/script/1/Status.RUNNING'
memory check
curl 'http://192.168.X.Y/rpc/Script.GetStatus?id=1'
 */
function _handleStatutRUNNING(request, response) {
  // console.log(request);
  let responseCode = 200;
  let responseBody = JSON.stringify(RUNNING, null, 4);

  response.code = responseCode;
  response.body = responseBody;
  response.send();
}

/*
Is the thermostat is true (connected) counter increase.
Otherwise, it decreases.
counter is bounded in the value range.
 */
function _handleTimer(event, ud) {
  let t = RUNNING.thermostatInput;
  let c = RUNNING.mainCounter;

  c = c + ((t > 0) ? +1 : -1);
  if (c < CONFIG.min_count) c = CONFIG.min_count;
  if (c > CONFIG.max_count) c = CONFIG.max_count;

  if (c !== RUNNING.mainCounter) {
    RUNNING.mainCounter = c;
    Shelly.emitEvent("countChanged");
  }
}

function  _handlerThermostatEvent(event, ud) {
  logger(["commande thermostat :", event.info.state], "INFO");
  RUNNING.thermostatInput = event.info.state;
}

/*
event dispatcher.
event input : the thermostat is connected to the first entry.
timer : just in case of. But never activated.
script/countChanged : a special trick trigger each time a key value is modified (counter, delestage).
      This activates relay value calculation.
switch events are simply ignored.
 */
function eventDispatchHandler(event, ud) {
  logger(["got event ", event.name], "INFO");

  if (event.name === "input" && event.id === 0) {
    _handlerThermostatEvent(event);
  } else if (event.name === "script" && event.info.event === "countChanged") {
    _handleCountContext(RUNNING );
  }
}


function _delestage(topic, payload) {
  logger(["delestage is ", payload], "INFO");
  if (payload === "true")
    RUNNING.delestage = true;
  else if (payload === "false")
    RUNNING.delestage = false;
  else
    logger("invalid usage ", "ERROR");
  Shelly.emitEvent("countChanged");
}


function boot() {

  // this times increase and decrease counter to smoothly open/close each relays.
  countTimer = Timer.set(CONFIG.timer_interval * 1000, true, _handleTimer);
  Shelly.addEventHandler(eventDispatchHandler, null);
  // retrieve the thermostat input state
  Shelly.call("Input.getStatus", {"id": 0},
    function (result, error_code, error_message) {
      if (error_code !== 0) {
        console.log(error_message);
      } else {
        // console.log(result);
        RUNNING.thermostatInput = result.state;
      }
    }
  );
  // prepare delestage http request
  //let url = HTTPServer.registerEndpoint(CONFIG.DELESTAGE_URL, _handleDelestage);
  HTTPServer.registerEndpoint(CONFIG.STATUS_URL, _handleStatutRUNNING);

  MQTT.subscribe(CONFIG.MQTT_DELESTAGE_TOPIC, _delestage)

  logger(["let rock"], "INFO");
}

// main
boot();
