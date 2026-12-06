use std::net::{TcpListener, TcpStream};
use std::io::{Read, Write};
use std::fs;
//https://reintech.io/blog/building-web-server-using-rust
// ill formulate something better
fn main(){
    let listener=TcpListener::bind("127.0.0.1:7878").expect("Failed to bind to port 7878");
    println!("Server listening on http://127.0.0.1:7878");
    for stream in listener.incoming(){
        match stream{
            Ok(stream)=>{handle_connection(stream);}
            Err(e)=>{eprintln!("Connection failed: {}", e);}
        }
    }
}
fn handle_connection(mut stream: TcpStream) {
    let mut buffer=[0;1024];
    match stream.read(&mut buffer) {
        Ok(_)=>{
            let request = String::from_utf8_lossy(&buffer[..]);
            if request.starts_with("GET / HTTP/1.1") {
                match fs::read_to_string("index.html"){
                    Ok(contents)=>{send_response(&mut stream, "200 OK", "text/html", &contents);}
                    Err(_)=>{send_response(&mut stream,"500 INTERNAL SERVER ERROR","text/html","500 Internal Server ErrorFailed to read file.");}
                }
            }else send_response(&mut stream,"404 NOT FOUND","text/html","404 Not Found");
        }
        Err(e)=>eprintln!("Failed to read from connection: {}",e),
    }
}
fn send_response(stream:&mut TcpStream,status:&str,content_type:&str,body:&str){
    let response=format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\n\r\n{}",
        status,
        content_type,
        body.len(),
        body
    );
    if let Err(e)=stream.write_all(response.as_bytes()){eprintln!("Failed to send response: {}", e);}
    if let Err(e)=stream.flush(){eprintln!("Failed to flush stream: {}", e);}
}