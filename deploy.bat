@echo off
echo Deploiement vers le NUC...
scp -r "C:\Users\sebas\Documents\Claude\Blindtest\blindtest-server\*" pi@192.168.1.71:/home/pi/Blindtest/blindtest-server/
ssh pi@192.168.4.1 "pm2 restart blindtest"
echo Done !
pause