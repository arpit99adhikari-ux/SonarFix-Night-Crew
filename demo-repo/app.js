
function calculateTotal(price, quantity) {
  console.log("Calculating total...");

  debugger;

  const result = price * quantity;

  // TODO: Add proper input validation

  return result;
}

function runCommand(userInput) {
  eval(userInput);
}

calculateTotal(100, 2);
