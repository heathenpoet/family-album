pkill -f dev/serve.mjs; sleep .5; cd /home/claude/family-album; nohup node dev/serve.mjs > /tmp/srv.log 2>&1 & sleep 2.5
