import { rmSync, mkdirSync, existsSync, writeFileSync, readFileSync } from "fs";
import { execSync } from "child_process";
import { join } from "path";

const TEMP_DIR = "./temp";
const REPORTS_DIR = "./reports";

// ANSI color codes for beautiful console output
const colors = {
  reset: "\x1b[0m",
  bright: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  red: "\x1b[31m",
  bgCyan: "\x1b[46m",
  bgGreen: "\x1b[42m",
  bgYellow: "\x1b[43m",
  bgBlue: "\x1b[44m",
};

// Heavy dependencies to test with
const HEAVY_DEPS = [
  "@emotion/react",
  "@emotion/styled",
  "@mui/material",
  "@mui/icons-material",
  "lodash",
  "moment",
  "axios",
  "react-query",
  "d3",
  "chart.js",
  "react-chartjs-2",
  "formik",
  "yup",
  "date-fns",
  "ramda",
  "uuid",
  "clsx",
  "framer-motion",
  "react-hook-form",
  "zod",
];

function log(message) {
  console.log(`[BENCHMARK] ${message}`);
}

function execCommand(command, cwd = process.cwd()) {
  log(`Executing: ${command}`);
  try {
    execSync(command, { cwd, stdio: "inherit", shell: true });
  } catch (error) {
    log(`Error executing command: ${command}`);
    throw error;
  }
}

function getDirectorySize(dirPath) {
  try {
    const output = execSync(`du -sk "${dirPath}"`, { encoding: "utf8" });
    const sizeInKB = parseInt(output.split("\t")[0]);
    return sizeInKB;
  } catch (error) {
    log(`Error getting size for ${dirPath}`);
    return 0;
  }
}

function formatSize(sizeInKB) {
  if (sizeInKB < 1024) {
    return `${sizeInKB} KB`;
  } else if (sizeInKB < 1024 * 1024) {
    return `${(sizeInKB / 1024).toFixed(2)} MB`;
  } else {
    return `${(sizeInKB / (1024 * 1024)).toFixed(2)} GB`;
  }
}

function cleanTempFolder() {
  log("Cleaning temp folder...");
  if (existsSync(TEMP_DIR)) {
    rmSync(TEMP_DIR, { recursive: true, force: true });
  }
  mkdirSync(TEMP_DIR, { recursive: true });
}

function createNextApp(appName, appPath) {
  log(`Creating Next.js app: ${appName}`);
  execCommand(
    `yes '' | bunx create-next-app@latest ${appName} --ts --tailwind --app --no-src-dir --import-alias "@/*" --use-bun --no-git || true`,
    TEMP_DIR
  );
}

function configureStandaloneMode(appPath) {
  log(`Configuring standalone mode for ${appPath}`);
  const configPath = join(appPath, "next.config.ts");

  const standaloneConfig = `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
};

export default nextConfig;
`;

  writeFileSync(configPath, standaloneConfig);
}

function installHeavyDeps(appPath) {
  log(`Installing heavy dependencies in ${appPath}`);
  const depsString = HEAVY_DEPS.join(" ");
  execCommand(`bun add ${depsString}`, appPath);
}

function buildApp(appPath, appName, useCache = true) {
  if (!useCache) {
    log(`Cleaning .next folder for uncached build: ${appName}...`);
    const dotNextPath = join(appPath, ".next");
    if (existsSync(dotNextPath)) {
      rmSync(dotNextPath, { recursive: true, force: true });
    }
    log(`Building ${appName} (uncached)...`);
    const startTime = Date.now();
    execCommand("bun run build", appPath);
    const endTime = Date.now();
    return endTime - startTime;
  } else {
    // For cached builds, build twice: first to create cache, second to measure cached build time
    log(`Building ${appName} (first build to create cache)...`);
    execCommand("bun run build", appPath);
    log(`Building ${appName} (second build using cache)...`);
    const startTime = Date.now();
    execCommand("bun run build", appPath);
    const endTime = Date.now();
    return endTime - startTime;
  }
}

function measureAppSizes(appPath, appName, isStandalone) {
  let deploymentSize = 0;
  let nodeModulesSize = 0;
  let dotNextSize = 0;

  if (isStandalone) {
    // For standalone builds, only measure .next/standalone
    const standalonePath = join(appPath, ".next", "standalone");
    if (existsSync(standalonePath)) {
      deploymentSize = getDirectorySize(standalonePath);
      dotNextSize = deploymentSize; // For standalone, dotNextSize refers to standalone folder
    }
  } else {
    // Default mode needs .next + node_modules
    const dotNextPath = join(appPath, ".next");
    dotNextSize = getDirectorySize(dotNextPath);
    const nodeModulesPath = join(appPath, "node_modules");
    if (existsSync(nodeModulesPath)) {
      nodeModulesSize = getDirectorySize(nodeModulesPath);
    }
    deploymentSize = dotNextSize + nodeModulesSize;
  }

  return {
    appName,
    dotNextSize,
    nodeModulesSize: isStandalone ? null : nodeModulesSize,
    deploymentSize,
    dotNextSizeFormatted: formatSize(dotNextSize),
    nodeModulesSizeFormatted: isStandalone
      ? "N/A"
      : formatSize(nodeModulesSize),
    deploymentSizeFormatted: formatSize(deploymentSize),
    buildTime: null, // Will be set separately
    buildTimeFormatted: null,
  };
}

function formatTime(ms) {
  if (ms < 1000) {
    return `${ms}ms`;
  } else if (ms < 60000) {
    return `${(ms / 1000).toFixed(2)}s`;
  } else {
    const minutes = Math.floor(ms / 60000);
    const seconds = ((ms % 60000) / 1000).toFixed(2);
    return `${minutes}m ${seconds}s`;
  }
}

function generateReport(results) {
  log("Generating report...");

  if (!existsSync(REPORTS_DIR)) {
    mkdirSync(REPORTS_DIR, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const reportPath = join(REPORTS_DIR, `${timestamp}.txt`);

  let report = "=".repeat(80) + "\n";
  report += "Next.js Output Mode Benchmark Report\n";
  report += "=".repeat(80) + "\n\n";
  report += `Generated: ${new Date().toISOString()}\n\n`;

  results.forEach((result, index) => {
    report += `${index + 1}. ${result.appName}\n`;
    report += "-".repeat(80) + "\n";
    report += `   Build time:            ${result.buildTimeFormatted}\n`;
    report += `   .next size:             ${result.dotNextSizeFormatted}\n`;
    report += `   node_modules size:      ${result.nodeModulesSizeFormatted}\n`;
    report += `   Total deployment size:  ${result.deploymentSizeFormatted}\n`;
    report += "\n";
  });

  report += "=".repeat(80) + "\n";
  report += "Summary\n";
  report += "=".repeat(80) + "\n\n";

  const noDepsDefaultCached = results[0];
  const noDepsDefaultUncached = results[1];
  const noDepsStandaloneCached = results[2];
  const noDepsStandaloneUncached = results[3];
  const heavyDepsDefaultCached = results[4];
  const heavyDepsDefaultUncached = results[5];
  const heavyDepsStandaloneCached = results[6];
  const heavyDepsStandaloneUncached = results[7];

  report += `No Deps - Default:\n`;
  report += `  Deployment size (.next + node_modules):  ${noDepsDefaultCached.deploymentSizeFormatted}\n`;
  report += `  Cached build time:   ${noDepsDefaultCached.buildTimeFormatted}\n`;
  report += `  Uncached build time: ${noDepsDefaultUncached.buildTimeFormatted}\n\n`;

  report += `No Deps - Standalone:\n`;
  report += `  Deployment size (.next/standalone):  ${noDepsStandaloneCached.deploymentSizeFormatted}\n`;
  report += `  Cached build time:   ${noDepsStandaloneCached.buildTimeFormatted}\n`;
  report += `  Uncached build time: ${noDepsStandaloneUncached.buildTimeFormatted}\n\n`;

  report += `Heavy Deps - Default:\n`;
  report += `  Deployment size (.next + node_modules):  ${heavyDepsDefaultCached.deploymentSizeFormatted}\n`;
  report += `  Cached build time:   ${heavyDepsDefaultCached.buildTimeFormatted}\n`;
  report += `  Uncached build time: ${heavyDepsDefaultUncached.buildTimeFormatted}\n\n`;

  report += `Heavy Deps - Standalone:\n`;
  report += `  Deployment size (.next/standalone):  ${heavyDepsStandaloneCached.deploymentSizeFormatted}\n`;
  report += `  Cached build time:   ${heavyDepsStandaloneCached.buildTimeFormatted}\n`;
  report += `  Uncached build time: ${heavyDepsStandaloneUncached.buildTimeFormatted}\n\n`;

  report += `Default vs Standalone Comparison:\n`;
  report += `  No Deps:\n`;
  report += `    Default:    ${noDepsDefaultCached.deploymentSizeFormatted}\n`;
  report += `    Standalone: ${noDepsStandaloneCached.deploymentSizeFormatted}\n`;
  report += `    Difference: ${formatSize(
    noDepsStandaloneCached.deploymentSize - noDepsDefaultCached.deploymentSize
  )}\n`;
  report += `  Heavy Deps:\n`;
  report += `    Default:    ${heavyDepsDefaultCached.deploymentSizeFormatted}\n`;
  report += `    Standalone: ${heavyDepsStandaloneCached.deploymentSizeFormatted}\n`;
  report += `    Difference: ${formatSize(
    heavyDepsStandaloneCached.deploymentSize -
      heavyDepsDefaultCached.deploymentSize
  )}\n\n`;

  report += `Impact of Dependencies:\n`;
  report += `  Default mode:    ${formatSize(
    heavyDepsDefaultCached.deploymentSize - noDepsDefaultCached.deploymentSize
  )} increase\n`;
  report += `  Standalone mode: ${formatSize(
    heavyDepsStandaloneCached.deploymentSize -
      noDepsStandaloneCached.deploymentSize
  )} increase\n\n`;

  writeFileSync(reportPath, report);
  log(`Report saved to: ${reportPath}`);

  // Print beautiful console output
  printBeautifulReport(results, reportPath);
}

function printBeautifulReport(results, reportPath) {
  const noDepsDefaultCached = results[0];
  const noDepsDefaultUncached = results[1];
  const noDepsStandaloneCached = results[2];
  const noDepsStandaloneUncached = results[3];
  const heavyDepsDefaultCached = results[4];
  const heavyDepsDefaultUncached = results[5];
  const heavyDepsStandaloneCached = results[6];
  const heavyDepsStandaloneUncached = results[7];

  console.log("\n");
  console.log(
    colors.bright +
      colors.cyan +
      "╔═══════════════════════════════════════════════════════════════════════════════╗" +
      colors.reset
  );
  console.log(
    colors.bright +
      colors.cyan +
      "║" +
      colors.reset +
      colors.bright +
      "                    📊 Next.js Output Mode Benchmark Results                   " +
      colors.cyan +
      "║" +
      colors.reset
  );
  console.log(
    colors.bright +
      colors.cyan +
      "╚═══════════════════════════════════════════════════════════════════════════════╝" +
      colors.reset
  );
  console.log("");

  // Individual results
  results.forEach((result, index) => {
    const emoji = result.appName.includes("standalone") ? "📦" : "📁";
    const modeColor = result.appName.includes("standalone")
      ? colors.green
      : colors.yellow;
    const cacheEmoji = result.appName.includes("uncached") ? "🔄" : "💾";

    console.log(
      colors.bright +
        `${emoji} ${cacheEmoji} ${index + 1}. ${result.appName}` +
        colors.reset
    );
    console.log(
      colors.dim +
        "   ───────────────────────────────────────────────────────────────────────────" +
        colors.reset
    );
    console.log(
      `   ${colors.blue}•${colors.reset} Build time:            ${colors.bright}${result.buildTimeFormatted}${colors.reset}`
    );
    if (result.appName.includes("standalone")) {
      console.log(
        `   ${colors.blue}•${colors.reset} .next/standalone:     ${colors.bright}${result.dotNextSizeFormatted}${colors.reset}`
      );
    } else {
      console.log(
        `   ${colors.blue}•${colors.reset} .next size:            ${colors.bright}${result.dotNextSizeFormatted}${colors.reset}`
      );
      console.log(
        `   ${colors.blue}•${colors.reset} node_modules:          ${colors.bright}${result.nodeModulesSizeFormatted}${colors.reset}`
      );
    }
    console.log(
      `   ${colors.blue}•${colors.reset} ${modeColor}Total deployment:      ${colors.bright}${result.deploymentSizeFormatted}${colors.reset}`
    );
    console.log("");
  });

  console.log(
    colors.bright +
      colors.magenta +
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" +
      colors.reset
  );
  console.log(
    colors.bright + colors.magenta + "  📈 Summary & Comparisons" + colors.reset
  );
  console.log(
    colors.bright +
      colors.magenta +
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" +
      colors.reset
  );
  console.log("");

  // Size comparisons (main focus)
  const noDepsChange =
    noDepsStandaloneCached.deploymentSize - noDepsDefaultCached.deploymentSize;
  const noDepsArrow = noDepsChange > 0 ? "📈" : "📉";
  const noDepsColor = noDepsChange > 0 ? colors.red : colors.green;

  console.log(
    colors.bright +
      "  🔹 No Dependencies - Default vs Standalone" +
      colors.reset
  );
  console.log(
    `     Default:      ${colors.yellow}${noDepsDefaultCached.deploymentSizeFormatted}${colors.reset} ${colors.dim}(.next + node_modules)${colors.reset}`
  );
  console.log(
    `     Standalone:   ${colors.green}${noDepsStandaloneCached.deploymentSizeFormatted}${colors.reset} ${colors.dim}(.next/standalone)${colors.reset}`
  );
  console.log(
    `     ${noDepsArrow} Difference:  ${noDepsColor}${formatSize(
      Math.abs(noDepsChange)
    )}${colors.reset} ${noDepsChange > 0 ? "larger" : "smaller"}`
  );
  console.log(
    `     ${colors.dim}Cached build time: Default ${noDepsDefaultCached.buildTimeFormatted} / Standalone ${noDepsStandaloneCached.buildTimeFormatted}${colors.reset}`
  );
  console.log(
    `     ${colors.dim}Uncached build time: Default ${noDepsDefaultUncached.buildTimeFormatted} / Standalone ${noDepsStandaloneUncached.buildTimeFormatted}${colors.reset}`
  );
  console.log("");

  const heavyDepsChange =
    heavyDepsStandaloneCached.deploymentSize -
    heavyDepsDefaultCached.deploymentSize;
  const heavyDepsArrow = heavyDepsChange > 0 ? "📈" : "📉";
  const heavyDepsColor = heavyDepsChange > 0 ? colors.red : colors.green;

  console.log(
    colors.bright +
      "  🔹 Heavy Dependencies - Default vs Standalone" +
      colors.reset
  );
  console.log(
    `     Default:      ${colors.yellow}${heavyDepsDefaultCached.deploymentSizeFormatted}${colors.reset} ${colors.dim}(.next + node_modules)${colors.reset}`
  );
  console.log(
    `     Standalone:   ${colors.green}${heavyDepsStandaloneCached.deploymentSizeFormatted}${colors.reset} ${colors.dim}(.next/standalone)${colors.reset}`
  );
  console.log(
    `     ${heavyDepsArrow} Difference:  ${heavyDepsColor}${formatSize(
      Math.abs(heavyDepsChange)
    )}${colors.reset} ${heavyDepsChange > 0 ? "larger" : "smaller"}`
  );
  console.log(
    `     ${colors.dim}Cached build time: Default ${heavyDepsDefaultCached.buildTimeFormatted} / Standalone ${heavyDepsStandaloneCached.buildTimeFormatted}${colors.reset}`
  );
  console.log(
    `     ${colors.dim}Uncached build time: Default ${heavyDepsDefaultUncached.buildTimeFormatted} / Standalone ${heavyDepsStandaloneUncached.buildTimeFormatted}${colors.reset}`
  );
  console.log("");

  // Impact of Dependencies (Cached)
  const defaultIncrease =
    heavyDepsDefaultCached.deploymentSize - noDepsDefaultCached.deploymentSize;
  const standaloneIncrease =
    heavyDepsStandaloneCached.deploymentSize -
    noDepsStandaloneCached.deploymentSize;

  console.log(
    colors.bright + "  🔹 Impact of Heavy Dependencies (Cached)" + colors.reset
  );
  console.log(
    `     Default mode:    ${colors.yellow}+${formatSize(defaultIncrease)}${
      colors.reset
    } ${colors.dim}(${(
      (defaultIncrease / noDepsDefaultCached.deploymentSize) *
      100
    ).toFixed(1)}% increase)${colors.reset}`
  );
  console.log(
    `     Standalone mode: ${colors.green}+${formatSize(standaloneIncrease)}${
      colors.reset
    } ${colors.dim}(${(
      (standaloneIncrease / noDepsStandaloneCached.deploymentSize) *
      100
    ).toFixed(1)}% increase)${colors.reset}`
  );
  console.log("");

  console.log(
    colors.dim +
      "  💾 Full report saved to: " +
      colors.cyan +
      reportPath +
      colors.reset
  );
  console.log("");
}

async function runBenchmark() {
  console.log(
    "\n" +
      colors.bright +
      colors.cyan +
      "╔═══════════════════════════════════════════════════════════════════════════════╗" +
      colors.reset
  );
  console.log(
    colors.bright +
      colors.cyan +
      "║" +
      colors.reset +
      colors.bright +
      "                  🚀 Starting Next.js Output Mode Benchmark                   " +
      colors.cyan +
      "║" +
      colors.reset
  );
  console.log(
    colors.bright +
      colors.cyan +
      "╚═══════════════════════════════════════════════════════════════════════════════╝" +
      colors.reset
  );

  // Clean temp folder
  cleanTempFolder();

  const apps = [
    {
      name: "no-deps-default-cached",
      hasHeavyDeps: false,
      isStandalone: false,
      useCache: true,
    },
    {
      name: "no-deps-default-uncached",
      hasHeavyDeps: false,
      isStandalone: false,
      useCache: false,
    },
    {
      name: "no-deps-standalone-cached",
      hasHeavyDeps: false,
      isStandalone: true,
      useCache: true,
    },
    {
      name: "no-deps-standalone-uncached",
      hasHeavyDeps: false,
      isStandalone: true,
      useCache: false,
    },
    {
      name: "heavy-deps-default-cached",
      hasHeavyDeps: true,
      isStandalone: false,
      useCache: true,
    },
    {
      name: "heavy-deps-default-uncached",
      hasHeavyDeps: true,
      isStandalone: false,
      useCache: false,
    },
    {
      name: "heavy-deps-standalone-cached",
      hasHeavyDeps: true,
      isStandalone: true,
      useCache: true,
    },
    {
      name: "heavy-deps-standalone-uncached",
      hasHeavyDeps: true,
      isStandalone: true,
      useCache: false,
    },
  ];

  const results = [];

  for (const app of apps) {
    console.log(
      "\n" + colors.bright + colors.cyan + "═".repeat(80) + colors.reset
    );
    console.log(
      colors.bright +
        colors.yellow +
        `⚙️  Processing: ${app.name}` +
        colors.reset
    );
    console.log(colors.cyan + "═".repeat(80) + colors.reset);

    const appPath = join(TEMP_DIR, app.name);

    // Create app
    createNextApp(app.name, appPath);

    // Configure standalone mode if needed
    if (app.isStandalone) {
      configureStandaloneMode(appPath);
    }

    // Install heavy deps if needed
    if (app.hasHeavyDeps) {
      installHeavyDeps(appPath);
    }

    // Build app and measure time
    const buildTime = buildApp(appPath, app.name, app.useCache);

    // Measure sizes
    const sizes = measureAppSizes(appPath, app.name, app.isStandalone);
    sizes.buildTime = buildTime;
    sizes.buildTimeFormatted = formatTime(buildTime);
    results.push(sizes);

    log(
      `${app.name} - Build time: ${sizes.buildTimeFormatted}, Deployment size: ${sizes.deploymentSizeFormatted}`
    );
    if (app.isStandalone) {
      log(`  (.next/standalone: ${sizes.dotNextSizeFormatted})`);
    } else {
      log(
        `  (.next: ${sizes.dotNextSizeFormatted} + node_modules: ${sizes.nodeModulesSizeFormatted})`
      );
    }
  }

  // Generate report
  generateReport(results);

  console.log(
    colors.bright +
      colors.green +
      "✅ Benchmark completed successfully!" +
      colors.reset
  );
}

// Run the benchmark
runBenchmark().catch((error) => {
  console.error("Benchmark failed:", error);
  process.exit(1);
});
