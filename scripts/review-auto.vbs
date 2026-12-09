' 스토어 새 후기 자동 게시(작업 스케줄러 BeetReviewAuto 매일 19:30, scripts/review-auto.mjs 참고).
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\topnote-social"
sh.Run "node scripts\review-auto.mjs", 0, True
