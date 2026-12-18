CREATE TABLE IF NOT EXISTS AccountAccess (
 userId TEXT PRIMARY KEY REFERENCES User(id) ON DELETE CASCADE,
 invite TEXT UNIQUE, expiresAt TEXT, activatedAt TEXT, signedInAt TEXT
);
CREATE TABLE IF NOT EXISTS Throttle (
 bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, untilTime INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS WorkFile (
 id TEXT PRIMARY KEY REFERENCES File(id) ON DELETE CASCADE,
 submissionId TEXT NOT NULL REFERENCES Submission(id), bytes BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_access_login ON AccountAccess(signedInAt);
CREATE INDEX IF NOT EXISTS ix_throttle_time ON Throttle(untilTime);
CREATE UNIQUE INDEX IF NOT EXISTS ix_user_login ON User(lower(email));
CREATE INDEX IF NOT EXISTS ix_directory ON User(schoolId,role,isActive,name);
CREATE INDEX IF NOT EXISTS ix_school_class ON Class(schoolId,isActive);
CREATE INDEX IF NOT EXISTS ix_membership ON Enrollment(studentId,status,classId);
CREATE INDEX IF NOT EXISTS ix_work ON Assignment(classId,status,dueDate);
CREATE INDEX IF NOT EXISTS ix_submitted ON Submission(studentId,submittedAt);
CREATE INDEX IF NOT EXISTS ix_gradebook ON Grade(studentId,gradedAt);
CREATE INDEX IF NOT EXISTS ix_notices ON Announcement(classId,createdAt);
CREATE INDEX IF NOT EXISTS ix_alert ON Notification(userId,read,createdAt);
CREATE INDEX IF NOT EXISTS ix_inbox ON Message(receiverId,read,createdAt);
CREATE INDEX IF NOT EXISTS ix_sent ON Message(senderId,createdAt);
CREATE INDEX IF NOT EXISTS ix_expiry ON Session(expiresAt);
CREATE INDEX IF NOT EXISTS ix_files ON WorkFile(submissionId);
CREATE INDEX IF NOT EXISTS ix_register ON Attendance(classId,date);
CREATE TABLE IF NOT EXISTS DisplayPreference (
 userId TEXT PRIMARY KEY REFERENCES User(id) ON DELETE CASCADE,
 language TEXT NOT NULL CHECK(language IN ('en','fr','es')),
 large INTEGER NOT NULL DEFAULT 0, contrast INTEGER NOT NULL DEFAULT 0, quiet INTEGER NOT NULL DEFAULT 0
);
