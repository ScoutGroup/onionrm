// Characterization tests for behaviour that depends on lodash semantics
// (flatten, merge, transform, some, pick/omit) plus the hat -> crypto swap
// and the enforce ip4 pattern. They were written against lodash 2.4.2 and must
// keep passing unchanged on lodash 4.x.
var _      = require('lodash');
var should = require('should');
var enforce = require('enforce');
var helper = require('../support/spec_helper');
var ORM    = require('../../');

describe("lodash compatibility", function () {
	var db = null;
	var statements = [];
	var originalExec = null;

	before(function (done) {
		helper.connect(function (connection) {
			db = connection;
			originalExec = db.driver.execSimpleQuery;
			db.driver.execSimpleQuery = function (query) {
				statements.push(query);
				return originalExec.apply(this, arguments);
			};

			return done();
		});
	});

	after(function () {
		db.driver.execSimpleQuery = originalExec;
		db.close();
	});

	beforeEach(function () {
		statements = [];
	});

	var matching = function (re) {
		return statements.filter(function (q) { return re.test(q); });
	};

	describe("Drivers/DDL/SQL sync with many associations", function () {
		var Owner, Pet;

		before(function (done) {
			Owner = db.define("lc_owner", { name: String });
			Pet   = db.define("lc_pet",   { name: String });
			Owner.hasMany("pets", Pet, { since: Number, note: String }, { reverse: "owners" });

			helper.dropSync([ Owner, Pet ], done);
		});

		it("should create the merge table with both keys, extra props and indexed keys", function (done) {
			statements = [];

			Owner.sync(function (err) {
				should.not.exist(err);

				db.driver.execQuery(
					"SELECT column_name, data_type FROM information_schema.columns " +
					"WHERE table_name = 'lc_owner_pets' ORDER BY column_name",
					function (err, cols) {
						should.not.exist(err);

						_.map(cols, 'column_name').should.eql([ "lc_owner_id", "note", "pets_id", "since" ]);

						db.driver.execQuery(
							"SELECT indexdef FROM pg_indexes WHERE tablename = 'lc_owner_pets'",
							function (err, idx) {
								should.not.exist(err);

								var defs = _.map(idx, 'indexdef').join("\n");

								defs.should.match(/\(lc_owner_id\)/);
								defs.should.match(/\(pets_id\)/);
								// extra props are merged AFTER indexing, so they must not be indexed
								defs.should.not.match(/\(since\)/);
								defs.should.not.match(/\(note\)/);

								return done();
							}
						);
					}
				);
			});
		});

		it("should issue the same CREATE TABLE statement for the merge table on repeat sync", function (done) {
			// table already exists: sync must not try to re-create it
			Owner.sync(function (err) {
				should.not.exist(err);
				matching(/CREATE TABLE.*lc_owner_pets/i).length.should.equal(0);

				return done();
			});
		});
	});

	describe("setAccessor argument shapes (_.flatten on arguments)", function () {
		var Owner, Pet, owner, pets;

		before(function (done) {
			Owner = db.define("lc_set_owner", { name: String });
			Pet   = db.define("lc_set_pet",   { name: String });
			Owner.hasMany("pets", Pet, {}, { reverse: "owners" });

			helper.dropSync([ Owner, Pet ], function (err) {
				should.not.exist(err);

				Pet.create([ { name: "a" }, { name: "b" }, { name: "c" } ], function (err, items) {
					should.not.exist(err);
					pets = items;

					Owner.create({ name: "o" }, function (err, o) {
						should.not.exist(err);
						owner = o;

						return done();
					});
				});
			});
		});

		var names = function (cb) {
			owner.getPets(function (err, items) {
				should.not.exist(err);
				cb(_.map(items, 'name').sort());
			});
		};

		it("should accept varargs", function (done) {
			owner.setPets(pets[0], pets[1], function (err) {
				should.not.exist(err);
				names(function (n) { n.should.eql([ "a", "b" ]); done(); });
			});
		});

		it("should accept an array", function (done) {
			owner.setPets([ pets[1], pets[2] ], function (err) {
				should.not.exist(err);
				names(function (n) { n.should.eql([ "b", "c" ]); done(); });
			});
		});

		it("should accept an array followed by more items", function (done) {
			owner.setPets([ pets[0] ], pets[2], function (err) {
				should.not.exist(err);
				names(function (n) { n.should.eql([ "a", "c" ]); done(); });
			});
		});

		it("should accept nested arrays", function (done) {
			owner.setPets([ [ pets[0] ], [ pets[1] ] ], function (err) {
				should.not.exist(err);
				names(function (n) { n.should.eql([ "a", "b" ]); done(); });
			});
		});

		it("should clear associations when called with only a callback", function (done) {
			owner.setPets(function (err) {
				should.not.exist(err);
				names(function (n) { n.should.eql([]); done(); });
			});
		});
	});

	describe("ChainFind argument shapes (_.flatten on arguments)", function () {
		var Person;

		before(function (done) {
			Person = db.define("lc_person", { name: String, surname: String });

			helper.dropSync(Person, function (err) {
				should.not.exist(err);
				Person.create([
					{ name: "John", surname: "Doe" },
					{ name: "Jane", surname: "Doe" }
				], done);
			});
		});

		var distinctSql = function (chain, cb) {
			statements = [];
			chain.all(function (err) {
				should.not.exist(err);
				cb(matching(/DISTINCT ON/i)[0]);
			});
		};

		it("distinct_on should accept varargs", function (done) {
			distinctSql(Person.find().distinct_on("surname", "name").order("surname").order("name"), function (sql) {
				should.exist(sql);
				sql.should.match(/DISTINCT ON \(.*surname.*,.*name.*\)/);
				done();
			});
		});

		it("distinct_on should accept an array", function (done) {
			distinctSql(Person.find().distinct_on([ "surname", "name" ]).order("surname").order("name"), function (sql) {
				should.exist(sql);
				sql.should.match(/DISTINCT ON \(.*surname.*,.*name.*\)/);
				done();
			});
		});

		it("distinct_on should accept a single property", function (done) {
			distinctSql(Person.find().distinct_on("surname").order("surname"), function (sql) {
				should.exist(sql);
				sql.should.match(/DISTINCT ON \(.*surname.*\)/);
				sql.should.match(/DISTINCT ON \( "surname" \)/);
				done();
			});
		});
	});

	describe("db.driver.uid (hat replacement)", function () {
		it("should be a 32 character hex string", function () {
			db.driver.uid.should.be.a("string");
			db.driver.uid.should.match(/^[0-9a-f]{32}$/);
		});

		it("should be unique per connection", function (done) {
			helper.connect(function (other) {
				other.driver.uid.should.not.equal(db.driver.uid);
				other.close();
				done();
			});
		});
	});

	describe("enforce patterns.ipv4", function () {
		// 20.1.2.3 and 99.9.9.9 are rejected by enforce 0.1.7 (two digit first octet
		// other than 1x) and accepted from 0.2.0. 0.0.0.0 and 255.255.255.255 are
		// rejected by both (first and last octet must be 1-254).
		var valid   = [ "10.0.0.1", "20.1.2.3", "99.9.9.9", "192.168.1.254", "1.0.0.1" ];
		var invalid = [ "0.0.0.0", "255.255.255.255", "256.1.1.1", "1.1.1.256", "1.2.3", "1.2.3.4.5", "a.b.c.d", "", "999.999.999.999" ];

		valid.forEach(function (ip) {
			it("should accept " + ip, function (done) {
				enforce.patterns.ipv4("bad").validate(ip, function (err) {
					should.not.exist(err);
					done();
				});
			});
		});

		invalid.forEach(function (ip) {
			it("should reject '" + ip + "'", function (done) {
				enforce.patterns.ipv4("bad").validate(ip, function (err) {
					err.should.equal("bad");
					done();
				});
			});
		});
	});
});
