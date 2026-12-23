const express = require("express");
const app = express();
app.disable("x-powered-by");

app.get("/", (req, res) => {
    console.log("Server running");
    res.send("Welcome to SonarFix!");
});

app.get("/user", (req, res) => {
    res.send("User endpoint");
});

app.listen(3000);