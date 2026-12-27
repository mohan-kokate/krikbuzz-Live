CREATE TABLE matches(id TEXT PRIMARY KEY, seq INTEGER NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, round INTEGER NOT NULL, prediction_innings INTEGER, prediction_over INTEGER);
--> statement-breakpoint
CREATE TABLE balls(match_id TEXT NOT NULL, seq INTEGER NOT NULL, round INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL, data TEXT NOT NULL, line TEXT, PRIMARY KEY(match_id,seq));
--> statement-breakpoint
CREATE INDEX balls_round ON balls(match_id,round,seq);
--> statement-breakpoint
CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT NOT NULL,email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, digest TEXT NOT NULL, cost INTEGER NOT NULL,role TEXT NOT NULL DEFAULT 'fan' CHECK(role IN ('fan','admin')));
--> statement-breakpoint
CREATE TABLE sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE predictions(match_id TEXT NOT NULL, round INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,user_id TEXT NOT NULL REFERENCES users(id), bucket TEXT NOT NULL CHECK(bucket IN ('0-5','6-10','11+')),points INTEGER,actual INTEGER,PRIMARY KEY(match_id,round,innings,over_no,user_id));
--> statement-breakpoint
CREATE TABLE chat(id INTEGER PRIMARY KEY AUTOINCREMENT,match_id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id),text TEXT NOT NULL,at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_time ON chat(user_id,match_id,at);
--> statement-breakpoint
CREATE INDEX chat_match ON chat(match_id,id);
--> statement-breakpoint
CREATE TABLE limits(k TEXT PRIMARY KEY, attempts INTEGER NOT NULL,until_ms INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE summaries(match_id TEXT NOT NULL,round INTEGER NOT NULL,innings INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(match_id,round,innings));
--> statement-breakpoint
CREATE TABLE devices(endpoint TEXT PRIMARY KEY,subscription TEXT NOT NULL);
