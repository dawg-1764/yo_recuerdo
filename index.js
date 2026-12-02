const fs = require("fs");
const path = require("path");

//Initialize the express 'app' object
let express = require("express");
let app = express();

//Initialize HTTP server
let http = require("http");
let server = http.createServer(app);

//Initialize socket.io
let io = require("socket.io");
io = new io.Server(server);

//Attention/fade logic (see lib/memory.js)
const { seedState, registerSockets } = require("./lib/memory");

//Static case files (what the sources say) and dynamic state (what visitors did)
const CASES_FILE = path.join(__dirname, "data", "cases.json");
const STATE_FILE = path.join(__dirname, "data", "state.json");

const cases = JSON.parse(fs.readFileSync(CASES_FILE, "utf8"));

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch (err) {
    return {}; //first run, or an unreadable file: start fresh
  }
}

//Write state to disk, at most once per second
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2), (err) => {
      if (err) console.log("Could not save state: " + err.message);
    });
  }, 1000);
}

//Give every case a state entry. Run with STAGGER=1 for demos so the
//cases start at different levels of fade.
const state = seedState(cases, loadState(), {
  stagger: process.env.STAGGER === true,
});
save();

//Flush the last changes if the server is stopped with Ctrl+C
process.on("SIGINT", () => {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  process.exit();
});

app.use("/", express.static(path.join(__dirname, "public")));

//The client fetches the static case data from here
app.get("/api/cases", (req, res) => res.json(cases));

//'port' variable allows for deployment
let port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log("App listening at port: " + port);
});

//Visit counting, fade settings and live updates live in lib/memory.js
registerSockets(io, state, save);

//Listen for a client to connect and disconnect (logging only)
io.on("connection", (socket) => {
  console.log("We have a new client: " + socket.id);

  socket.on("disconnect", () => {
    console.log("A client has disconnected: " + socket.id);
  });
});