### Get session ID

<p align="center">
  <a href="sessions.mbuvitech.site">
    <img src="https://img.shields.io/badge/Session-blue?logo=heroku" width="200">
  </a>
</p>

---

### Deploy to Heroku

1. **One-click deploy**  
   Click the button below. It opens Heroku and creates an app from this repo.

   <p align="center">
     <a href="https://dashboard.heroku.com/new?template=https://github.com/cheekydavy/mbuvimd-superX">
       <img src="https://img.shields.io/badge/Deploy-Heroku-green?logo=heroku" alt="Deploy on Heroku" width="200">
     </a>
   </p>

2. **Set config**  
  - **SESSION_ID_1..N** (required): Provide one base64 session per bot using separate env vars `SESSION_ID_1`, `SESSION_ID_2`, ...
  - **OWNER_1..N** (optional): Provide owner numbers paired by index with the sessions using `OWNER_1`, `OWNER_2`, ...
  - `DATABASE_URL`: set this to your external PostgreSQL connection string. If you prefer to use Heroku Postgres you can still add it manually via **Resources → Add-ons → Heroku Postgres**, but it will not be created automatically.

3. **Deploy**  
   - Click **Deploy app**.  
   - When the build finishes, open the app URL (or **Open app**) so the bot can start and connect.

4. **After first connect**  
   - In WhatsApp, the bot sends you a welcome with a **Check vars** button.  
   - Use **.checkvars** to see config, **.setvar** (or the button) to change prefix, owner number, always online, auto like status, etc.  
   - Set owner number: **.setowner 254746440595** (your number with country code, no +).

**Summary**

| In Heroku (config vars) | In bot (Postgres, via .checkvars / .setvar) |
|-------------------------|---------------------------------------------|
| `SESSION_ID_1..N` (per-bot envs) | PREFIX, OWNER_NUMBER, ALWAYS_ONLINE, AUTO_LIKE_STATUS, ALIVE_MSG, etc. |

Using per-bot env vars:

- Set `SESSION_ID_1`, `SESSION_ID_2`, ... for each bot session (base64). 
- Optionally set `OWNER_1`, `OWNER_2`, ... to assign an owner number per bot. 

Only the per-bot `SESSION_ID_N` envs are used to start bots; other configuration values are stored in Postgres and managed with **.checkvars** and **.setvar**.
