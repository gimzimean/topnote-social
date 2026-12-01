' 스레드 예약 글을 창 없이 올림(작업 스케줄러 BeetThreadsQueue 10분마다, scripts/threads-queue-local.mjs 참고).
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\topnote-social"
sh.Run "node scripts\threads-queue-local.mjs", 0, True
