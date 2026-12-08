async function testFlow() {
  console.log('Testing login and workspaces flow...\n');
  
  // 1. Login
  console.log('1. Logging in...');
  const loginRes = await fetch('http://localhost:3000/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'demo@ledgerlens.local',
      password: 'demo@password123'
    })
  });
  
  console.log('   Status:', loginRes.status);
  const loginData = await loginRes.json();
  console.log('   Response:', JSON.stringify(loginData, null, 2));
  
  if (!loginRes.ok) {
    console.log('   Login failed!');
    return;
  }

  const sessionId = loginData.data.sessionId;
  console.log('   Session ID:', sessionId);

  // 2. Try to fetch workspaces WITH session ID
  console.log('\n2. Fetching workspaces with session ID...');
  const wsRes = await fetch('http://localhost:3000/api/workspaces', {
    headers: {
      'x-session-id': sessionId
    }
  });
  
  console.log('   Status:', wsRes.status);
  const wsData = await wsRes.json();
  console.log('   Response:', JSON.stringify(wsData, null, 2).slice(0, 500));
}

testFlow().catch(console.error);
