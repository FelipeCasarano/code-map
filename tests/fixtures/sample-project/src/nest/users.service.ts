export class UsersService {
  findUser(id: string) {
    return { id };
  }

  authenticateUser(email: string, password: string) {
    return { email, password };
  }
}
