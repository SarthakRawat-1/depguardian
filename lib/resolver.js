const chalk = require("chalk");
const prompts = require("prompts");
const fs = require("fs").promises;
const path = require("path");
const ora = require("ora");
const utils = require("./utils");

class ConflictResolver {
  constructor(analysis, options = {}) {
    this.analysis = analysis;
    this.options = options;
    this.resolutions = new Map();
    this.config = analysis.config || utils.getDefaultConfig();
  }

  async resolve() {
    if (this.analysis.conflicts.length === 0) {
      console.log(chalk.green("✅ No conflicts to resolve!\n"));
      return;
    }

    console.log(
      chalk.yellow(`Found ${this.analysis.conflicts.length} conflict(s)\n`)
    );

    if (this.options.simulate) {
      return this.simulateResolutions();
    }

    if (this.options.interactive) {
      return this.interactiveResolve();
    }

    if (this.options.auto) {
      return this.autoResolve();
    }

    this.showSuggestions();
  }

  showSuggestions() {
    console.log(chalk.bold.blue("💡 Suggested Resolutions:\n"));

    this.analysis.conflicts.forEach((conflict, index) => {
      console.log(chalk.bold(`${index + 1}. ${conflict.package}`));
      console.log(`   ${chalk.gray("Issue:")} ${conflict.description}`);

      if (conflict.suggestion) {
        const action = conflict.suggestion.action;
        const version = conflict.suggestion.version;
        const reason = conflict.suggestion.reason;

        console.log(
          `   ${chalk.green("→")} ${action.toUpperCase()}: ${version || reason}`
        );
      }
      console.log();
    });

    console.log(chalk.cyan("\nTo apply resolutions:"));
    console.log(
      chalk.white("  depguardian resolve --interactive  ") +
        chalk.gray("# Choose resolutions interactively")
    );
    console.log(
      chalk.white("  depguardian resolve --auto         ") +
        chalk.gray("# Apply safe resolutions automatically")
    );
    console.log(
      chalk.white("  depguardian resolve --simulate     ") +
        chalk.gray("# Preview changes without applying")
    );
    console.log();
  }

  async interactiveResolve() {
    console.log(chalk.bold.blue("🔧 Interactive Conflict Resolution\n"));

    for (const conflict of this.analysis.conflicts) {
      console.log(chalk.yellow(`\n${conflict.package}`));
      console.log(chalk.gray(conflict.description));

      const choices = this.generateChoices(conflict);

      const response = await prompts({
        type: "select",
        name: "action",
        message: "Choose resolution:",
        choices,
        initial: 0,
      });

      if (response.action === "skip") {
        console.log(chalk.gray("Skipped"));
        continue;
      }

      this.resolutions.set(conflict.package, response.action);
      console.log(
        chalk.green(
          `✓ Will ${response.action.action} to ${response.action.version}`
        )
      );
    }

    if (this.resolutions.size > 0) {
      const confirm = await prompts({
        type: "confirm",
        name: "apply",
        message: `Apply ${this.resolutions.size} resolution(s)?`,
        initial: true,
      });

      if (confirm.apply) {
        await this.applyResolutions();
      }
    }
  }

  generateChoices(conflict) {
    const choices = [];

    if (conflict.suggestion) {
      choices.push({
        title: `${conflict.suggestion.action} to ${
          conflict.suggestion.version || "suggested"
        }`,
        description: conflict.suggestion.reason,
        value: conflict.suggestion,
      });
    }

    if (conflict.installedVersions) {
      conflict.installedVersions.forEach((version) => {
        choices.push({
          title: `Pin to ${version}`,
          description: `Use version ${version}`,
          value: { action: "pin", version },
        });
      });
    }

    choices.push({
      title: "Skip for now",
      description: "Don't resolve this conflict",
      value: "skip",
    });

    return choices;
  }

  async autoResolve() {
    console.log(chalk.bold.blue("🤖 Automatic Resolution\n"));

    const spinner = ora("Analyzing safe resolutions...").start();

    const autoResolveEnabled = this.config.autoResolve || this.options.auto;

    // Only auto-resolve low and medium severity conflicts with clear suggestions
    const safeConflicts = this.analysis.conflicts.filter(
      (c) =>
        c.severity !== "high" &&
        c.suggestion &&
        c.suggestion.action !== "manual"
    );

    spinner.succeed(`Found ${safeConflicts.length} safe resolution(s)`);

    if (safeConflicts.length === 0) {
      console.log(chalk.yellow("\nNo safe automatic resolutions available."));
      console.log(
        chalk.cyan("Use --interactive mode for manual resolution.\n")
      );
      return;
    }

    if (!autoResolveEnabled && !this.options.auto) {
      console.log(
        chalk.yellow(
          "\nAuto-resolve is disabled. Use --auto flag or enable in config.\n"
        )
      );
      return;
    }

    safeConflicts.forEach((conflict) => {
      this.resolutions.set(conflict.package, conflict.suggestion);
      console.log(
        chalk.green(
          `✓ ${conflict.package}: ${conflict.suggestion.action} to ${conflict.suggestion.version}`
        )
      );
    });

    await this.applyResolutions();
  }

  async simulateResolutions() {
    console.log(chalk.bold.blue("🔮 Simulation Mode\n"));

    const changes = [];

    this.analysis.conflicts.forEach((conflict) => {
      if (conflict.suggestion && conflict.suggestion.action !== "manual") {
        changes.push({
          package: conflict.package,
          action: conflict.suggestion.action,
          version: conflict.suggestion.version,
          severity: conflict.severity,
        });
      }
    });

    if (changes.length === 0) {
      console.log(
        chalk.yellow("No automatic resolutions available to simulate.\n")
      );
      return;
    }

    console.log(chalk.bold("Proposed Changes:\n"));

    changes.forEach((change) => {
      const icon =
        {
          upgrade: "⬆️",
          downgrade: "⬇️",
          pin: "📌",
          install: "➕",
        }[change.action] || "🔧";

      console.log(`${icon}  ${chalk.cyan(change.package)}`);
      console.log(`   Action: ${chalk.yellow(change.action)}`);
      console.log(`   Version: ${chalk.green(change.version)}`);
      console.log(`   Severity: ${this.colorSeverity(change.severity)}`);
      console.log();
    });

    console.log(chalk.bold("Impact Analysis:\n"));
    console.log(`Total changes: ${changes.length}`);
    console.log(`Packages affected: ${changes.length}`);
    console.log(
      `\n${chalk.gray(
        "Note: No changes were applied. Run without --simulate to apply."
      )}\n`
    );
  }

  async applyResolutions() {
    const spinner = ora("Applying resolutions...").start();

    try {
      await this.updatePackageJson();

      await this.cleanLockfile();

      spinner.succeed("Resolutions applied successfully");

      console.log(chalk.bold.green("\n✅ Done!\n"));
      console.log(chalk.cyan("Next steps:"));
      console.log(
        `  1. Run ${chalk.white(
          this.getInstallCommand()
        )} to update dependencies`
      );
      console.log(`  2. Test your application thoroughly`);
      console.log(`  3. Commit the changes if everything works\n`);
    } catch (error) {
      spinner.fail("Failed to apply resolutions");
      throw error;
    }
  }

  async updatePackageJson() {
    const pkgPath = path.join(this.analysis.projectPath, "package.json");
    const pkg = { ...this.analysis.packageJson };

    // Update versions based on resolutions
    for (const [packageName, resolution] of this.resolutions.entries()) {
      if (resolution.version) {
        if (pkg.dependencies && pkg.dependencies[packageName]) {
          pkg.dependencies[packageName] = resolution.version;
        }
        if (pkg.devDependencies && pkg.devDependencies[packageName]) {
          pkg.devDependencies[packageName] = resolution.version;
        }
      }
    }

    const shouldBackup =
      this.config.createBackup !== false && this.options.backup !== false;
    if (shouldBackup) {
      await utils.createBackup(pkgPath);
    }

    await utils.writeJsonFile(pkgPath, pkg);
  }

  async cleanLockfile() {
    const lockfileNames = {
      npm: "package-lock.json",
      yarn: "yarn.lock",
      pnpm: "pnpm-lock.yaml",
    };
    const lockfileName =
      lockfileNames[this.analysis.manager] || "package-lock.json";

    const lockPath = path.join(this.analysis.projectPath, lockfileName);

    const shouldBackup =
      this.config.createBackup !== false && this.options.backup !== false;
    if (shouldBackup) {
      await utils.createBackup(lockPath);
    }

    try {
      await fs.unlink(lockPath);
    } catch (error) {
      // Lockfile might not exist
    }
  }

  async clean() {
    console.log(chalk.bold.blue("🧹 Cleaning Lockfile\n"));

    const spinner = ora("Analyzing lockfile...").start();

    try {
      await this.cleanLockfile();

      spinner.succeed("Lockfile cleaned");

      console.log(chalk.bold.green("\n✅ Lockfile removed\n"));
      console.log(
        chalk.cyan(
          `Run ${chalk.white(
            this.getInstallCommand()
          )} to regenerate a clean lockfile.\n`
        )
      );
    } catch (error) {
      spinner.fail("Failed to clean lockfile");
      throw error;
    }
  }

  getInstallCommand() {
    const commands = {
      npm: "npm install",
      yarn: "yarn install",
      pnpm: "pnpm install",
    };
    return commands[this.analysis.manager] || "npm install";
  }

  colorSeverity(severity) {
    const colors = {
      high: chalk.red,
      medium: chalk.yellow,
      low: chalk.gray,
    };
    return (colors[severity] || chalk.white)(severity.toUpperCase());
  }
}

module.exports = ConflictResolver;
