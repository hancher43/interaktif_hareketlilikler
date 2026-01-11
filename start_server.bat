@echo off
echo Starting local HTTP server...
echo.
echo Open browser and go to: http://localhost:8000
echo Press Ctrl+C to stop the server
echo.
python -m http.server 8000
