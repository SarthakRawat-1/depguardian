#!/usr/bin/env node

const { Command } = require("commander");
const chalk = require("chalk");
const path = require("path");
const DependencyAnalyzer = require("../lib/analyzer");
const Visualizer = require("../lib/visualizer");
const ConflictResolver = require("../lib/resolver");
const packageJson = require("../package.json");

const program = new Command();

function handleError(error, options = {}) {
  console.error(chalk.red.bold("\n❌ Error:"), error.message);
  if (options.verbose) {
    console.error(error.stack);
  }
  process.exit(1);
}

program
  .name("depguardian")
  .description(
    "Analyze and resolve dependency conflicts in JavaScript projects"
  )
  .version(packageJson.version);

program
  .command("scan")
  .description("Scan project for dependency conflicts")
  .argument("[path]", "Path to project directory", ".")
  .option("-v, --verbose", "Enable verbose output")
  .option(
    "-f, --format <type>",
    "Output format (terminal|json|html)",
    "terminal"
  )
  .option("-o, --output <file>", "Output file path for json/html exports")
  .option("--manager <type>", "Package manager (npm|yarn|pnpm|auto)", "auto")
  .action(async (projectPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), projectPath);
      console.log(
        chalk.blue.bold("\n🔍 DepGuardian - Dependency Conflict Scanner\n")
      );
      console.log(chalk.gray(`Scanning: ${absolutePath}\n`));

      const analyzer = new DependencyAnalyzer(absolutePath, options);
      const analysis = await analyzer.analyze();

      const visualizer = new Visualizer(analysis, options);
      await visualizer.render();

      if (analysis.conflicts.length > 0) {
        console.log(
          chalk.yellow.bold(
            `\n⚠️  Found ${analysis.conflicts.length} conflict(s)\n`
          )
        );

        // Check if any suggestions are estimates
        const hasEstimates = analysis.conflicts.some(
          (c) =>
            c.suggestion &&
            c.suggestion.reason &&
            c.suggestion.reason.includes("(estimate)")
        );

        if (hasEstimates) {
          console.log(
            chalk.gray(
              "Note: Some version suggestions are estimates. Run with internet connection for exact versions.\n"
            )
          );
        }

        process.exit(1);
      } else {
        console.log(chalk.green.bold("\n✅ No conflicts detected!\n"));
      }
    } catch (error) {
      handleError(error, options);
    }
  });

program
  .command("resolve")
  .description("Analyze conflicts and suggest resolutions")
  .argument("[path]", "Path to project directory", ".")
  .option("-v, --verbose", "Enable verbose output")
  .option("-a, --auto", "Automatically apply safest resolutions")
  .option("-i, --interactive", "Interactive resolution mode")
  .option("--simulate", "Simulate fixes without applying")
  .option("--manager <type>", "Package manager (npm|yarn|pnpm|auto)", "auto")
  .action(async (projectPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), projectPath);
      console.log(chalk.blue.bold("\n🔧 DepGuardian - Conflict Resolver\n"));
      console.log(chalk.gray(`Analyzing: ${absolutePath}\n`));

      const analyzer = new DependencyAnalyzer(absolutePath, options);
      const analysis = await analyzer.analyze();

      if (analysis.conflicts.length === 0) {
        console.log(chalk.green.bold("✅ No conflicts to resolve!\n"));
        return;
      }

      const resolver = new ConflictResolver(analysis, options);
      await resolver.resolve();
    } catch (error) {
      handleError(error, options);
    }
  });

program
  .command("clean")
  .description("Generate clean lockfile with resolved dependencies")
  .argument("[path]", "Path to project directory", ".")
  .option("-v, --verbose", "Enable verbose output")
  .option("--manager <type>", "Package manager (npm|yarn|pnpm|auto)", "auto")
  .option("--backup", "Create backup of original lockfile", true)
  .action(async (projectPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), projectPath);
      console.log(chalk.blue.bold("\n🧹 DepGuardian - Lockfile Cleaner\n"));
      console.log(chalk.gray(`Cleaning: ${absolutePath}\n`));

      const analyzer = new DependencyAnalyzer(absolutePath, options);
      const analysis = await analyzer.analyze();

      const resolver = new ConflictResolver(analysis, options);
      await resolver.clean();
    } catch (error) {
      handleError(error, options);
    }
  });

program
  .command("ci")
  .description("CI mode: scan and fail on conflicts")
  .argument("[path]", "Path to project directory", ".")
  .option(
    "--severity <level>",
    "Minimum severity to fail (high|medium|low)",
    "medium"
  )
  .option("--json", "Output JSON report")
  .action(async (projectPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), projectPath);

      const analyzer = new DependencyAnalyzer(absolutePath, options);
      const analysis = await analyzer.analyze();

      const severityLevels = { low: 1, medium: 2, high: 3 };
      const minSeverity = severityLevels[options.severity] || 2;

      const criticalConflicts = analysis.conflicts.filter(
        (c) => severityLevels[c.severity] >= minSeverity
      );

      if (options.json) {
        console.log(
          JSON.stringify(
            {
              conflicts: criticalConflicts.length,
              total: analysis.conflicts.length,
              details: criticalConflicts,
            },
            null,
            2
          )
        );
      } else {
        console.log(`Conflicts found: ${criticalConflicts.length}`);
      }

      if (criticalConflicts.length > 0) {
        process.exit(1);
      }
    } catch (error) {
      handleError(error, options);
    }
  });

program
  .command("update")
  .description("Automatically update packages to resolve conflicts")
  .argument("[path]", "Path to project directory", ".")
  .option("-v, --verbose", "Enable verbose output")
  .option("--dry-run", "Show what would be updated without applying")
  .option("--manager <type>", "Package manager (npm|yarn|pnpm|auto)", "auto")
  .action(async (projectPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), projectPath);
      console.log(chalk.blue.bold("\n🔄 DepGuardian - Auto Update\n"));
      console.log(chalk.gray(`Analyzing: ${absolutePath}\n`));

      const analyzer = new DependencyAnalyzer(absolutePath, options);
      const analysis = await analyzer.analyze();

      if (analysis.conflicts.length === 0) {
        console.log(chalk.green.bold("✅ No conflicts to resolve!\n"));
        return;
      }

      // Extract update suggestions
      const updates = [];
      analysis.conflicts.forEach((conflict) => {
        if (
          conflict.suggestion &&
          conflict.suggestion.action === "update-parent" &&
          conflict.suggestion.reason
        ) {
          const match = conflict.suggestion.reason.match(
            /Update: (.+?)@([\d.]+) → ([\d.]+)/
          );
          if (match) {
            updates.push({
              package: match[1],
              from: match[2],
              to: match[3],
              conflict: conflict.package,
            });
          }
        }
      });

      if (updates.length === 0) {
        console.log(
          chalk.yellow(
            "No automatic updates available. Use 'depguardian resolve --interactive' for manual resolution.\n"
          )
        );
        return;
      }

      console.log(chalk.bold("Packages to update:\n"));
      updates.forEach((update) => {
        console.log(
          `  ${chalk.cyan(update.package)}: ${chalk.gray(
            update.from
          )} → ${chalk.green(update.to)} ${chalk.gray(
            `(fixes ${update.conflict})`
          )}`
        );
      });
      console.log();

      if (options.dryRun) {
        console.log(chalk.yellow("Dry run - no changes applied.\n"));
        return;
      }

      const prompts = require("prompts");
      const response = await prompts({
        type: "confirm",
        name: "proceed",
        message: `Update ${updates.length} package(s)?`,
        initial: true,
      });

      if (!response.proceed) {
        console.log(chalk.gray("Update cancelled.\n"));
        return;
      }

      const { execSync } = require("child_process");
      const spinner = require("ora")("Updating packages...").start();

      try {
        for (const update of updates) {
          const installCmd = {
            npm: `npm install ${update.package}@${update.to}`,
            yarn: `yarn add ${update.package}@${update.to}`,
            pnpm: `pnpm add ${update.package}@${update.to}`,
          }[analysis.manager];

          execSync(installCmd, {
            cwd: absolutePath,
            stdio: options.verbose ? "inherit" : "pipe",
          });
        }

        spinner.succeed("Packages updated successfully");

        console.log(chalk.green.bold("\n✅ Updates applied!\n"));
        console.log(chalk.cyan("Next steps:"));
        console.log("  1. Test your application");
        console.log(
          "  2. Run 'depguardian scan' to verify conflicts are resolved"
        );
        console.log("  3. Commit the changes\n");
      } catch (error) {
        spinner.fail("Update failed");
        console.error(chalk.red(`\nError: ${error.message}\n`));
        process.exit(1);
      }
    } catch (error) {
      handleError(error, options);
    }
  });

program
  .command("graph")
  .description("Visualize dependency graph")
  .argument("[path]", "Path to project directory", ".")
  .option("-v, --verbose", "Enable verbose output")
  .option("-p, --package <name>", "Focus on specific package")
  .option("-d, --depth <number>", "Maximum depth to show", "3")
  .option("-o, --output <file>", "Output file (supports .html, .json)")
  .option("--conflicts-only", "Show only packages involved in conflicts")
  .action(async (projectPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), projectPath);
      console.log(chalk.blue.bold("\n📊 DepGuardian - Dependency Graph\n"));
      console.log(chalk.gray(`Analyzing: ${absolutePath}\n`));

      const analyzer = new DependencyAnalyzer(absolutePath, options);
      const analysis = await analyzer.analyze();

      const visualizer = new Visualizer(analysis, options);
      visualizer.renderGraph();
    } catch (error) {
      handleError(error, options);
    }
  });

program
  .command("monorepo")
  .description("Scan multiple projects in a monorepo")
  .argument("[path]", "Path to monorepo root", ".")
  .option(
    "-p, --pattern <glob>",
    "Glob pattern for package locations",
    "packages/*"
  )
  .option("-v, --verbose", "Enable verbose output")
  .option(
    "-f, --format <type>",
    "Output format (terminal|json|html)",
    "terminal"
  )
  .option("-o, --output <file>", "Output file path for json/html exports")
  .action(async (repoPath, options) => {
    try {
      const absolutePath = path.resolve(process.cwd(), repoPath);
      console.log(chalk.blue.bold("\n📦 DepGuardian - Monorepo Scanner\n"));
      console.log(chalk.gray(`Scanning: ${absolutePath}\n`));
      console.log(chalk.gray(`Pattern: ${options.pattern}\n`));

      const utils = require("../lib/utils");
      const packages = await utils.findPackageJsonFiles(
        absolutePath,
        options.pattern
      );

      if (packages.length === 0) {
        console.log(
          chalk.yellow(
            `No packages found matching pattern: ${options.pattern}\n`
          )
        );
        return;
      }

      console.log(chalk.green(`Found ${packages.length} package(s)\n`));

      const results = [];
      let totalConflicts = 0;

      for (const pkg of packages) {
        console.log(
          chalk.cyan(`\n📦 Analyzing: ${pkg.packageJson.name || pkg.path}`)
        );

        try {
          const analyzer = new DependencyAnalyzer(pkg.path, options);
          const analysis = await analyzer.analyze();

          results.push({
            name: pkg.packageJson.name,
            path: pkg.path,
            conflicts: analysis.conflicts.length,
            stats: analysis.stats,
            details: analysis,
          });

          totalConflicts += analysis.conflicts.length;

          if (analysis.conflicts.length > 0) {
            console.log(
              chalk.yellow(
                `   ⚠️  ${analysis.conflicts.length} conflict(s) found`
              )
            );
          } else {
            console.log(chalk.green("   ✅ No conflicts"));
          }
        } catch (error) {
          console.log(chalk.red(`   ❌ Error: ${error.message}`));
          results.push({
            name: pkg.packageJson.name,
            path: pkg.path,
            error: error.message,
          });
        }
      }

      console.log(chalk.bold.blue("\n\n📊 Monorepo Summary\n"));
      console.log(`Total packages scanned: ${packages.length}`);
      console.log(`Total conflicts found: ${totalConflicts}`);

      const packagesWithConflicts = results.filter(
        (r) => r.conflicts && r.conflicts > 0
      );
      console.log(`Packages with conflicts: ${packagesWithConflicts.length}\n`);

      if (options.format === "json" && options.output) {
        const fs = require("fs").promises;
        await fs.writeFile(
          options.output,
          JSON.stringify(
            {
              summary: {
                totalPackages: packages.length,
                totalConflicts,
                packagesWithConflicts: packagesWithConflicts.length,
              },
              packages: results,
            },
            null,
            2
          )
        );
        console.log(chalk.green(`Report saved to ${options.output}\n`));
      }

      if (totalConflicts > 0) {
        process.exit(1);
      }
    } catch (error) {
      handleError(error, options);
    }
  });

program.parse();
