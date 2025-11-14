const fs = require("fs").promises;
const path = require("path");

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf8");
    return JSON.parse(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`File not found: ${filePath}`);
    }
    throw new Error(`Failed to parse JSON from ${filePath}: ${error.message}`);
  }
}

async function writeJsonFile(filePath, data, indent = 2) {
  const content = JSON.stringify(data, null, indent) + "\n";
  await fs.writeFile(filePath, content, "utf8");
}

async function loadConfig(projectPath) {
  const configPath = path.join(projectPath, ".depguardianrc.json");

  if (await fileExists(configPath)) {
    return await readJsonFile(configPath);
  }

  return getDefaultConfig();
}

function getDefaultConfig() {
  return {
    severity: "medium",
    ignore: [],
    rules: {},
    autoResolve: false,
    createBackup: true,
  };
}

function shouldIgnorePackage(packageName, config) {
  return config.ignore && config.ignore.includes(packageName);
}

function getPackageRule(packageName, config) {
  return config.rules && config.rules[packageName];
}

async function createBackup(filePath) {
  if (await fileExists(filePath)) {
    const backupPath = `${filePath}.backup`;
    await fs.copyFile(filePath, backupPath);
    return backupPath;
  }
  return null;
}

async function findPackageJsonFiles(rootPath, pattern = "packages/*") {
  const packages = [];

  try {
    const dirs = await fs.readdir(path.join(rootPath, pattern.split("/")[0]));

    for (const dir of dirs) {
      const pkgPath = path.join(
        rootPath,
        pattern.split("/")[0],
        dir,
        "package.json"
      );
      if (await fileExists(pkgPath)) {
        packages.push({
          path: path.join(rootPath, pattern.split("/")[0], dir),
          packageJson: await readJsonFile(pkgPath),
        });
      }
    }
  } catch (error) {
    // Directory might not exist
  }

  return packages;
}

function isValidSemverRange(range) {
  const semver = require("semver");
  try {
    return semver.validRange(range) !== null;
  } catch {
    return false;
  }
}

module.exports = {
  fileExists,
  readJsonFile,
  writeJsonFile,
  loadConfig,
  getDefaultConfig,
  shouldIgnorePackage,
  getPackageRule,
  createBackup,
  findPackageJsonFiles,
  isValidSemverRange,
};
