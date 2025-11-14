#!/usr/bin/env node

// Load chalk, but work without it
let chalk;
try {
  chalk = require("chalk");
} catch {
  chalk = {
    bold: { blue: (s) => s, cyan: (s) => s, red: (s) => s, green: (s) => s },
    green: (s) => s,
    red: (s) => s,
    gray: (s) => s,
  };
}

global.describe = function (suiteName, fn) {
  console.log(chalk.bold.blue(`\n${suiteName}`));
  fn();
};

global.it = function (testName, fn) {
  try {
    fn();
    console.log(chalk.green(`  ✓ ${testName}`));
  } catch (error) {
    console.log(chalk.red(`  ✗ ${testName}`));
    console.log(chalk.red(`    ${error.message}`));
    if (error.stack) {
      console.log(chalk.gray(error.stack.split("\n").slice(1, 4).join("\n")));
    }
    process.exitCode = 1;
  }
};

async function runTests() {
  console.log(chalk.bold.cyan("\n🧪 Running DepGuardian Tests\n"));

  try {
    require("./depguardian.test.js");

    if (process.exitCode === 1) {
      console.log(chalk.bold.red("\n❌ Some tests failed\n"));
    } else {
      console.log(chalk.bold.green("\n✅ All tests passed!\n"));
    }
  } catch (error) {
    console.error(chalk.bold.red("\n❌ Test execution failed:"), error.message);
    process.exit(1);
  }
}

runTests();
