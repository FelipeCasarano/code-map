import { UsersService } from "./users.service";

export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  findUser(id: string) {
    return this.usersService.findUser(id);
  }

  loginEndpoint(email: string, password: string) {
    return this.usersService.authenticateUser(email, password);
  }
}
