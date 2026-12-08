async function testAPI() {
  console.log('Testing API endpoints...\n');
  
  try {
    // Test 1: Check if backend is responding
    console.log('1. Testing backend health...');
    const health = await fetch('http://localhost:3000/health');
    console.log('   Status:', health.status);
    if (health.ok) {
      const data = await health.json();
      console.log('   Response:', data);
    }
  } catch (err) {
    console.log('   Error:', err.message);
  }

  try {
    // Test 2: Try workspaces endpoint
    console.log('\n2. Testing /api/workspaces (without credentials)...');
    const ws1 = await fetch('http://localhost:3000/api/workspaces');
    console.log('   Status:', ws1.status);
    const data1 = await ws1.json();
    console.log('   Response:', JSON.stringify(data1, null, 2).slice(0, 200));
  } catch (err) {
    console.log('   Error:', err.message);
  }

  try {
    // Test 3: Try with credentials
    console.log('\n3. Testing /api/workspaces (with credentials)...');
    const ws2 = await fetch('http://localhost:3000/api/workspaces', {
      credentials: 'include'
    });
    console.log('   Status:', ws2.status);
    const data2 = await ws2.json();
    console.log('   Response:', JSON.stringify(data2, null, 2).slice(0, 200));
  } catch (err) {
    console.log('   Error:', err.message);
  }

  try {
    // Test 4: Check session endpoint
    console.log('\n4. Testing /api/auth/me...');
    const me = await fetch('http://localhost:3000/api/auth/me', {
      credentials: 'include'
    });
    console.log('   Status:', me.status);
    const meData = await me.json();
    console.log('   Response:', JSON.stringify(meData, null, 2).slice(0, 200));
  } catch (err) {
    console.log('   Error:', err.message);
  }
}

testAPI();
