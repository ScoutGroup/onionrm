var Mocha    = require("mocha");
var globSync = require("glob").globSync;
var path     = require("path");
var common   = require("./common");
var logging  = require("./logging");
// glob 9+ treats backslashes as escapes, so the pattern must use forward slashes
var location = path.join(__dirname, "integration", "**", "*.js").split(path.sep).join("/");
var mocha    = new Mocha({
	reporter: "progress"
});

switch (common.hasConfig(common.protocol())) {
	case 'not-defined':
		logging.error("There's no configuration for protocol **%s**", common.protocol());
		process.exit(0);
	case 'not-found':
		logging.error("**test/config.js** missing. Take a look at **test/config.example.js**");
		process.exit(0);
}

runTests();

function runTests() {
	var files = globSync(location).sort();

	if (files.length === 0) {
		logging.error("No test files found matching **%s**", location);
		process.exit(1);
	}

	files.forEach(function (file) {
		if (!shouldRunTest(file)) return;
		mocha.addFile(file);
	});

	logging.info("Testing **%s**", common.getConnectionString());

	mocha.run(function (failures) {
		process.exit(failures);
	});
}

function shouldRunTest(file) {
	var name  = path.basename(file).slice(0, -3)
	var proto = common.protocol();
	var exclude = ['model-aggregate','property-number-size','smart-types'];

	if (proto == "mongodb" && exclude.indexOf(name) >= 0) return false;

	return true;
}
