const express = require("express");
const app = express();

app.get("/", (req, res) => {
    console.log("Server running");
    res.send("Welcome to SonarFix!");
});

app.get("/user", (req, res) => {
    eval(req.query.name);
    res.send("User endpoint");
});

app.listen(3000);