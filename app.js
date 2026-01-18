const express = require("express");
const session = require("express-session");
const bodyParser = require("body-parser");
const http = require("http");
const { Server } = require("socket.io");
const { MongoClient } = require("mongodb");
const path = require("path");
const os = require("os");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// ----- CONFIG -----
app.set("view engine", "ejs");
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

// ----- SESSION -----
const sessionMiddleware = session({
  secret: "supersecretkey",
  resave: false,
  saveUninitialized: true
});

app.use(sessionMiddleware);

// ----- LOGGER HTTP GLOBAL -----
app.use((req, res, next) => {
  const user = req.session.user || "anon";
  console.log(
    `[${new Date().toISOString()}] ${req.method} ${req.url} user=${user}`
  );
  next();
});

// ----- MONGO -----
const mongoUrl = process.env.MONGO_URL || "mongodb://localhost:27017/discord_app";
const client = new MongoClient(mongoUrl);

let users, messages;

client.connect().then(() => {
  const db = client.db("discord_app");
  users = db.collection("users");
  messages = db.collection("messages");
  console.log("[MONGO] Conectado");
});

// ----- CHATS -----
let chats = ["general"];

// ---------- LOGIN ----------
app.get("/", (req, res) => {
  res.render("login", { error: null });
});
app.post("/", async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.render("login", { error: "Faltan datos" });
  }

  const user = await users.findOne({ username });

  if (!user) {
    return res.render("login", { error: "El usuario no existe" });
  }

  if (user.password !== password) {
    return res.render("login", { error: "Contraseña incorrecta" });
  }

  req.session.user = user.username;
  console.log(`[LOGIN] user=${user.username} from=${req.ip}`);

  res.redirect("/chat/general");
});

// ---------- REGISTER ----------
app.post("/register", async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.render("login", { error: "Faltan datos para registrarse" });
  }

  const exists = await users.findOne({ username });

  if (exists) {
    return res.render("login", { error: "El usuario ya existe" });
  }

  await users.insertOne({ username, password });

  console.log(`[REGISTER] user=${username} from=${req.ip}`);

  res.render("login", { error: "Usuario registrado correctamente. Ahora inicia sesión." });
});

// ---------- CHAT ----------
app.get("/chat/:chat", async (req, res) => {
  if (!req.session.user) return res.redirect("/");

  const chat = req.params.chat;
  if (!chats.includes(chat)) return res.redirect("/chat/general");

  const chatMessages = await messages.find({ chat }).toArray();

  res.render("chat", {
    user: req.session.user,
    chat,
    chats,
    messages: chatMessages
  });
});

// ---------- CREAR CHAT ----------
app.post("/create_chat", (req, res) => {
  if (!req.session.user) return res.redirect("/");

  const { chat_name } = req.body;
  if (chat_name && !chats.includes(chat_name)) {
    chats.push(chat_name);
  }
  res.redirect(`/chat/${chat_name}`);
});

// ---------- LOGOUT ----------
app.get("/logout", (req, res) => {
  const user = req.session.user;

  console.log(`[LOGOUT] user=${user} from=${req.ip}`);

  req.session.destroy();
  res.redirect("/");
});

// ---------- LIMPIAR CHAT ----------
app.post("/clear/:chat", async (req, res) => {
  if (!req.session.user) return res.redirect("/");
  await messages.deleteMany({ chat: req.params.chat });
  res.redirect(`/chat/${req.params.chat}`);
});

// ---------- SOCKET.IO ----------
io.on("connection", socket => {
  console.log(`[SOCKET] CONNECT id=${socket.id}`);

  socket.on("join", data => {
    console.log(`[JOIN] user=${data.user} chat=${data.chat}`);
    socket.join(data.chat);
  });

  socket.on("chat_message", async data => {
    if (!data.user || !data.msg) return;

    console.log(
      `[MSG] chat=${data.chat} user=${data.user} msg="${data.msg}"`
    );

    await messages.insertOne({
      user: data.user,
      msg: data.msg,
      chat: data.chat
    });

    io.to(data.chat).emit("chat_message", {
      user: data.user,
      msg: data.msg
    });
  });
});

// ---------- START ----------
const PORT = 3000;

const HOST_IP = process.env.HOST_IP;

server.listen(PORT, () => {
  console.log("Servidor corriendo en:");
  console.log(` http://localhost:${PORT}`);

  if (HOST_IP) {
    console.log(` http://${HOST_IP}:${PORT}`);
  }
});
